const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createBackupServer } = require('../server');

function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, options, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const body = buf.toString('utf8');
        let json = null;
        try {
          json = JSON.parse(body);
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode, body, buffer: buf, json });
      });
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cloud-backup-'));
  const server = createBackupServer({
    receiveDir: dir,
    port: 48950,
    pairCode: '123456',
    serverId: 'test-server-1',
    version: '0.2.0',
  });
  const state = await server.start();
  const base = `http://127.0.0.1:${state.port}`;

  // /api/info and /api/state must require auth and never expose pairCode over HTTP
  const denied = await request(`${base}/api/info`);
  assert.strictEqual(denied.status, 401, 'info must require pair code');
  const deniedState = await request(`${base}/api/state`);
  assert.strictEqual(deniedState.status, 401, 'state must require auth');

  const publicState = await request(`${base}/api/state`, { headers: { 'x-pair-code': '123456' } });
  assert.strictEqual(publicState.status, 200, 'authed state must return 200');
  assert.strictEqual(publicState.json.pairCode, undefined, 'http /api/state must never leak pairCode');
  assert.strictEqual(publicState.json.serverId, 'test-server-1');

  // Pair device and receive token
  const pairRes = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-1', deviceName: 'Pixel Phone' }),
  });
  assert.strictEqual(pairRes.status, 200, 'pair must succeed');
  assert.ok(pairRes.json.token, 'pair must issue device token');
  const token = pairRes.json.token;

  const info = await request(`${base}/api/info`, { headers: { 'x-device-token': token } });
  assert.strictEqual(info.status, 200, 'info must work with device token');
  assert.strictEqual(info.json.app, 'pc-cloud-backup');
  assert.strictEqual(info.json.serverId, 'test-server-1');

  // Upload file using device token
  const content = Buffer.from('hello backup');
  const uploadUrl = `${base}/api/upload?name=${encodeURIComponent('notes.txt')}&category=pdf&sub=Picked&device=TestPhone&modified=123456&key=k1`;
  const first = await request(uploadUrl, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' },
    body: content,
  });
  assert.strictEqual(first.status, 200, 'upload must return 200');
  assert.strictEqual(first.json.skipped, false, 'first upload is saved');
  assert.strictEqual(first.json.watermarked, false, 'watermark is off by default');
  const savedPath = path.join(dir, 'TestPhone', 'pdf', 'Picked', 'notes.txt');
  assert.strictEqual(fs.readFileSync(savedPath, 'utf8'), 'hello backup');

  // Pre-check endpoint
  const checkRes = await request(`${base}/api/check`, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({
      device: 'TestPhone',
      items: [
        { key: 'k1', name: 'notes.txt', category: 'pdf', sub: 'Picked', size: content.length, modified: 123456 },
        { key: 'k2', name: 'missing.txt', category: 'pdf', sub: 'Picked', size: 10, modified: 123456 },
      ],
    }),
  });
  assert.strictEqual(checkRes.status, 200);
  assert.strictEqual(checkRes.json.existing.k1, true, 'k1 already exists');
  assert.strictEqual(checkRes.json.existing.k2, false, 'k2 does not exist');

  // Same content is skipped
  const second = await request(uploadUrl, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' },
    body: content,
  });
  assert.strictEqual(second.status, 200);
  assert.strictEqual(second.json.skipped, true, 'same content is skipped');

  // Collision with different sourceKey keeps both files
  const collisionUrl = `${base}/api/upload?name=${encodeURIComponent('notes.txt')}&category=pdf&sub=Picked&device=TestPhone&modified=123999&key=k-other`;
  const collided = await request(collisionUrl, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' },
    body: Buffer.from('different file same name'),
  });
  assert.strictEqual(collided.status, 200);
  assert.strictEqual(collided.json.path, 'TestPhone/pdf/Picked/notes (2).txt');

  // Two-way Drive API: list & download
  const listRes = await request(`${base}/api/files?q=notes`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(listRes.status, 200);
  assert.strictEqual(listRes.json.total, 2, 'two files match query');
  assert.strictEqual(listRes.json.devices.includes('TestPhone'), true, 'device list includes TestPhone');
  assert.strictEqual(server.getState().stats.devices.TestPhone.count, 2, 'per-device stats match');

  const dlRes = await request(`${base}/api/download?path=${encodeURIComponent('TestPhone/pdf/Picked/notes.txt')}`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(dlRes.status, 200);
  assert.strictEqual(dlRes.body, 'hello backup');

  // Path traversal blocked
  const traversalRes = await request(`${base}/api/download?path=${encodeURIComponent('../package.json')}`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(traversalRes.status, 403);

  // Delete moves file to .Trash
  const delRes = await request(`${base}/api/delete`, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'TestPhone/pdf/Picked/notes (2).txt' }),
  });
  assert.strictEqual(delRes.status, 200);
  assert.strictEqual(fs.existsSync(path.join(dir, 'TestPhone', 'pdf', 'Picked', 'notes (2).txt')), false);

  // Revoke token
  server.revokeDevice('dev-1');
  const afterRevoke = await request(`${base}/api/info`, { headers: { 'x-device-token': token } });
  assert.strictEqual(afterRevoke.status, 401, 'revoked token must be rejected');

  // Folder change
  const nextDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cloud-backup-next-'));
  const changed = await server.setReceiveDir(nextDir);
  assert.strictEqual(changed.receiveDir, path.resolve(nextDir));
  const moved = await request(uploadUrl, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/octet-stream' },
    body: Buffer.from('second folder'),
  });
  assert.strictEqual(moved.status, 200);
  assert.strictEqual(
    fs.readFileSync(path.join(nextDir, 'TestPhone', 'pdf', 'Picked', 'notes.txt'), 'utf8'),
    'second folder'
  );

  // Rate limiting after 5 wrong attempts
  for (let i = 0; i < 5; i += 1) {
    await request(`${base}/api/info`, { headers: { 'x-pair-code': '000000' } });
  }
  const limited = await request(`${base}/api/info`, { headers: { 'x-pair-code': '123456' } });
  assert.strictEqual(limited.status, 429, 'rate limit must trigger after repeated failures');

  await server.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(nextDir, { recursive: true, force: true });
  console.log('server tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
