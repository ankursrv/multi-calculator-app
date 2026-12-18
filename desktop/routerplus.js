// RouterPlus client for the desktop app (PC Cloud Backup).
//
// The key stays on this PC. This module runs in the Node/Electron main process
// only, never in a phone or browser bundle. Docs:
//   https://app.routerplus.com/docs/agent-integration
//
// Before the first test call, add at least $25 of credit at
//   https://app.routerplus.com/console/billing
// Signup gives no free credit. RouterPlus matches the first $100.
// A 429 with error_type `insufficient_quota` means the balance is too low:
// ask the developer to add credit. Do not retry it.

const ROUTERPLUS_BASE_URL = 'https://api.routerplus.com/v1';
const ROUTERPLUS_BILLING_URL = 'https://app.routerplus.com/console/billing';
// Exact catalog id. Keep model ids in this one place.
const ROUTERPLUS_MODEL = 'gpt-4o-mini';
// Sent on every request so the gateway reserves a small hold, not 32,768 tokens.
const ROUTERPLUS_MAX_TOKENS = 400;
// Docs: keep a non-streaming client timeout above the gateway's 600 s budget.
const ROUTERPLUS_TIMEOUT_MS = 630000;
const MAX_ATTEMPTS = 2;
const MAX_RETRY_WAIT_MS = 30000;

class RouterPlusError extends Error {
  constructor(message, { code, status, requestId, upstreamStatus, billingUrl, retryable } = {}) {
    super(message);
    this.name = 'RouterPlusError';
    this.code = code || 'routerplus_error';
    this.status = status || 502;
    this.requestId = requestId || '';
    this.upstreamStatus = upstreamStatus == null ? null : upstreamStatus;
    this.billingUrl = billingUrl || '';
    this.retryable = !!retryable;
  }
}

function getApiKey(env = process.env) {
  return String((env && env.ROUTERPLUS_API_KEY) || '').trim();
}

function canonicalErrorType(body) {
  return (
    (body && body.error && body.error.metadata && body.error.metadata.error_type) ||
    (body && body.error && body.error.error_type) ||
    (body && body.error && body.error.code) ||
    ''
  );
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function chatCompletion({
  messages,
  model = ROUTERPLUS_MODEL,
  maxTokens = ROUTERPLUS_MAX_TOKENS,
  apiKey = getApiKey(),
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
} = {}) {
  if (!apiKey) {
    throw new RouterPlusError(
      'ROUTERPLUS_API_KEY is not set. Add it to the environment of the desktop app (see .env.example).',
      { code: 'routerplus_not_configured', status: 503 }
    );
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new RouterPlusError('messages are required.', { code: 'invalid_request', status: 400 });
  }

  const body = {
    model,
    max_tokens: maxTokens,
    temperature: 0.3,
    messages,
  };

  for (let attempt = 1; ; attempt += 1) {
    let res;
    try {
      res = await fetchImpl(`${ROUTERPLUS_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://github.com/ankursrv/multi-calculator-app',
          'X-Title': 'PC Cloud Backup',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(ROUTERPLUS_TIMEOUT_MS),
      });
    } catch (err) {
      if (attempt < MAX_ATTEMPTS) {
        await sleep(1000);
        continue;
      }
      throw new RouterPlusError(`Could not reach RouterPlus: ${err?.message || err}`, {
        code: 'network_error',
        status: 502,
        retryable: true,
      });
    }

    const requestId = res.headers.get('x-request-id') || '';
    const raw = await res.text();
    let payload = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }

    if (res.ok) {
      const text = (payload && payload.choices && payload.choices[0] && payload.choices[0].message && payload.choices[0].message.content) || '';
      const usage = (payload && payload.usage) || null;
      const cost = usage && typeof usage.cost === 'number' ? usage.cost : null;
      console.log(
        `[routerplus] request_id=${requestId || 'none'} model=${(payload && payload.model) || model} cost=${cost == null ? 'unknown' : cost}`
      );
      return { text, model: (payload && payload.model) || model, requestId, cost, usage };
    }

    const errorType = canonicalErrorType(payload) || (res.status === 429 ? 'rate_limit' : `http_${res.status}`);
    const message =
      (payload && payload.error && payload.error.message) || raw.slice(0, 300) || `RouterPlus returned HTTP ${res.status}.`;
    console.error(
      `[routerplus] failed request_id=${requestId || 'none'} status=${res.status} error_type=${errorType}`
    );

    // Out of credit: stop and tell the developer to add credit. Never retry.
    if (errorType === 'insufficient_quota') {
      throw new RouterPlusError(
        `RouterPlus credit is not enough. Add at least $25 at ${ROUTERPLUS_BILLING_URL} and try again.`,
        {
          code: 'insufficient_quota',
          status: 402,
          requestId,
          upstreamStatus: res.status,
          billingUrl: ROUTERPLUS_BILLING_URL,
        }
      );
    }

    const retryable =
      errorType === 'rate_limit' ||
      errorType === 'upstream_error' ||
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504;

    if (retryable && attempt < MAX_ATTEMPTS) {
      const retryAfter = Number(res.headers.get('retry-after')) || 1;
      await sleep(Math.min(Math.max(retryAfter, 0) * 1000, MAX_RETRY_WAIT_MS));
      continue;
    }

    throw new RouterPlusError(message, {
      code: errorType || 'routerplus_error',
      status: 502,
      requestId,
      upstreamStatus: res.status,
      retryable,
    });
  }
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function buildSummaryPrompt({ stats = {}, recent = [] } = {}) {
  const categories = Object.entries(stats.categories || {}).map(
    ([name, info]) => `${name}: ${info.count} files (${formatBytes(info.bytes)})`
  );
  const devices = Object.entries(stats.devices || {}).map(
    ([name, info]) => `${name}: ${info.count} files`
  );
  const recentNames = recent
    .slice(0, 8)
    .map((file) => file && file.name)
    .filter(Boolean);
  const lines = [
    `Total files: ${Number(stats.files) || 0} (${formatBytes(stats.bytes)})`,
    `Last backup: ${stats.lastBackup ? new Date(stats.lastBackup).toISOString() : 'never'}`,
    categories.length ? `Categories: ${categories.join('; ')}` : 'Categories: none',
    devices.length ? `Devices: ${devices.join('; ')}` : 'Devices: none',
    recentNames.length ? `Recent files: ${recentNames.join(', ')}` : 'Recent files: none',
  ];
  // Keep the system prompt first and identical on every call, so prompt caches stay warm.
  return [
    {
      role: 'system',
      content:
        'You summarize a PC backup library for its owner. Reply in 2 short sentences, plain text, no markdown.',
    },
    { role: 'user', content: `Backup library on this PC:\n${lines.join('\n')}` },
  ];
}

async function summarizeBackupLibrary(input = {}) {
  const { stats, recent, ...options } = input || {};
  return chatCompletion({ ...options, messages: buildSummaryPrompt({ stats, recent }) });
}

module.exports = {
  ROUTERPLUS_BASE_URL,
  ROUTERPLUS_BILLING_URL,
  ROUTERPLUS_MODEL,
  ROUTERPLUS_MAX_TOKENS,
  RouterPlusError,
  getApiKey,
  chatCompletion,
  buildSummaryPrompt,
  summarizeBackupLibrary,
};