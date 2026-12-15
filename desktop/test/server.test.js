const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createBackupServer } = require('../server');

function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, options, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        let json = null;
        try {
          json = JSON.parse(body);
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode, body, json });
      });
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-claude-backup-'));
  const server = createBackupServer({ receiveDir: dir, port: 48950, pairCode: '123456', version: '0.1.0' });
  const state = await server.start();
  const base = `http://127.0.0.1:${state.port}`;

  const denied = await request(`${base}/api/info`);
  assert.strictEqual(denied.status, 401, 'info must require pair code');

  const info = await request(`${base}/api/info`, { headers: { 'x-pair-code': '123456' } });
  assert.strictEqual(info.status, 200, 'info must return 200');
  assert.strictEqual(info.json.app, 'pc-claude-backup');

  const content = Buffer.from('hello backup');
  const uploadUrl = `${base}/api/upload?name=${encodeURIComponent('notes.txt')}&category=pdf&sub=Picked&device=TestPhone&modified=123`;
  const first = await request(uploadUrl, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/octet-stream' },
    body: content,
  });
  assert.strictEqual(first.status, 200, 'upload must return 200');
  assert.strictEqual(first.json.skipped, false, 'first upload is saved');
  const savedPath = path.join(dir, 'TestPhone', 'pdf', 'Picked', 'notes.txt');
  assert.strictEqual(fs.readFileSync(savedPath, 'utf8'), 'hello backup');

  const second = await request(uploadUrl, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/octet-stream' },
    body: content,
  });
  assert.strictEqual(second.status, 200, 'second upload must return 200');
  assert.strictEqual(second.json.skipped, true, 'same content is skipped');

  const bad = await request(uploadUrl, { method: 'POST', body: content });
  assert.strictEqual(bad.status, 401, 'upload without code must fail');

  const finalState = server.getState();
  assert.strictEqual(finalState.stats.files, 1, 'one file in stats');
  assert.strictEqual(finalState.stats.bytes, content.length, 'byte count matches');
  assert.strictEqual(finalState.stats.lastBackup > 0, true, 'last backup time is set');

  const nextDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-claude-backup-next-'));
  const changed = await server.setReceiveDir(nextDir);
  assert.strictEqual(changed.receiveDir, path.resolve(nextDir), 'receive folder changed');
  const moved = await request(uploadUrl, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/octet-stream' },
    body: Buffer.from('second folder'),
  });
  assert.strictEqual(moved.status, 200, 'upload after folder change must work');
  assert.strictEqual(
    fs.readFileSync(path.join(nextDir, 'TestPhone', 'pdf', 'Picked', 'notes.txt'), 'utf8'),
    'second folder',
    'new upload lands in the new folder'
  );

  await server.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(nextDir, { recursive: true, force: true });
  console.log('server tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
