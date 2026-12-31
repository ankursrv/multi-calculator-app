const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createBackupServer, sanitizeFileName, sanitizeSegment } = require('../server');

// Filename sanitizing: long names keep their extension, Windows reserved
// names (CON/NUL/...) can actually be created on disk.
assert.strictEqual(sanitizeFileName('photo.jpg'), 'photo.jpg');
assert.strictEqual(sanitizeFileName('CON.txt'), '_CON.txt');
assert.strictEqual(sanitizeFileName('nul'), '_nul');
assert.strictEqual(sanitizeSegment('AUX', 'x'), '_AUX');
const cleanedLong = sanitizeFileName(`${'a'.repeat(99)}.pdf`);
assert.ok(cleanedLong.length <= 90 && cleanedLong.endsWith('.pdf'), `long name must keep extension within 90 chars, got ${cleanedLong.length}`);
const routerPlus = require('../routerplus');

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
        resolve({ status: res.statusCode, body, buffer: buf, json, headers: res.headers });
      });
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cloud-backup-'));
  const metaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cloud-backup-meta-'));
  const fakeRouterPlus = {
    mode: 'ok',
    calls: 0,
    async summarizeBackupLibrary() {
      this.calls += 1;
      if (this.mode === 'quota') {
        const err = new Error('out of credit');
        err.code = 'insufficient_quota';
        throw err;
      }
      return {
        text: 'Two files are backed up from TestPhone.',
        model: 'gpt-4o-mini',
        requestId: 'req-test-1',
        cost: 0.0001,
      };
    },
  };
  const server = createBackupServer({
    receiveDir: dir,
    metaDir,
    port: 48950,
    pairCode: '123456',
    serverId: 'test-server-1',
    version: '0.2.0',
    routerPlus: fakeRouterPlus,
    aiCacheTtlMs: 60000,
    aiMinIntervalMs: 0,
  });
  const state = await server.start();
  const base = `http://127.0.0.1:${state.port}`;

  // /api/info and /api/state must require auth and never expose pairCode over HTTP
  const denied = await request(`${base}/api/info`);
  assert.strictEqual(denied.status, 401, 'info must require pair code');
  const deniedState = await request(`${base}/api/state`);
  assert.strictEqual(deniedState.status, 401, 'state must require auth');

  // Pair code alone must NOT authenticate non-pair endpoints anymore.
  const codeOnlyState = await request(`${base}/api/state`, { headers: { 'x-pair-code': '123456' } });
  assert.strictEqual(codeOnlyState.status, 401, 'pair code alone must not auth /api/state');
  const pairForState = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-1', deviceName: 'Pixel Phone' }),
  });
  assert.strictEqual(pairForState.status, 200, 'pair with code must still work');
  const publicState = await request(`${base}/api/state`, { headers: { 'x-device-token': pairForState.json.token } });
  assert.strictEqual(publicState.status, 200, 'token-authed state must return 200');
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

  // AI backup summary requires auth, calls RouterPlus, and maps insufficient quota
  const aiDenied = await request(`${base}/api/ai/summary`, { method: 'POST' });
  assert.strictEqual(aiDenied.status, 401, 'ai summary must require auth');
  const aiRes = await request(`${base}/api/ai/summary`, {
    method: 'POST',
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(aiRes.status, 200, 'ai summary must return 200');
  assert.strictEqual(aiRes.json.summary, 'Two files are backed up from TestPhone.');
  assert.strictEqual(aiRes.json.model, 'gpt-4o-mini');
  assert.strictEqual(fakeRouterPlus.calls, 1);
  fakeRouterPlus.mode = 'quota';
  // Change the library stats (different device, so later per-device counts
  // are unaffected) so a cached summary cannot mask the quota error path.
  const buster = await request(
    `${base}/api/upload?name=${encodeURIComponent('ai-buster.txt')}&category=pdf&sub=Picked&device=AiPhone&modified=333000&key=k-buster`,
    { method: 'POST', headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' }, body: Buffer.from('cache buster') }
  );
  assert.strictEqual(buster.status, 200, 'cache buster upload must succeed');
  const aiQuota = await request(`${base}/api/ai/summary`, {
    method: 'POST',
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(aiQuota.status, 402, 'insufficient quota asks for credit');
  assert.strictEqual(aiQuota.json.code, 'insufficient_quota');
  assert.ok(aiQuota.json.billingUrl.includes('/console/billing'));
  fakeRouterPlus.mode = 'ok';
  // Cache: an unchanged library must be served without another paid call.
  const aiAgain1 = await request(`${base}/api/ai/summary`, {
    method: 'POST',
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(aiAgain1.status, 200, 'ai summary after quota recovery must return 200');
  const callsAfterFresh = fakeRouterPlus.calls;
  const aiAgain2 = await request(`${base}/api/ai/summary`, {
    method: 'POST',
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(aiAgain2.status, 200);
  assert.strictEqual(aiAgain2.json.summary, aiAgain1.json.summary, 'cached summary text must match');
  assert.strictEqual(fakeRouterPlus.calls, callsAfterFresh, 'unchanged library must not trigger another paid AI call');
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

  // False-positive guard: same name+size is not enough without real evidence.
  // Missing modified must not count as existing (a changed file would be
  // silently skipped forever), and a different source item at the same path
  // must not count either. The exact same item (k1) must still dedupe.
  const checkGuardRes = await request(`${base}/api/check`, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({
      device: 'TestPhone',
      items: [
        { key: 'k-no-mod', name: 'notes.txt', category: 'pdf', sub: 'Picked', size: content.length, modified: 0 },
        { key: 'k-diff-source', name: 'notes.txt', category: 'pdf', sub: 'Picked', size: content.length, modified: 123456 },
        { key: 'k1', name: 'notes.txt', category: 'pdf', sub: 'Picked', size: content.length, modified: 123456 },
      ],
    }),
  });
  assert.strictEqual(checkGuardRes.status, 200);
  assert.strictEqual(checkGuardRes.json.existing['k-no-mod'], false, 'missing modified must not count as existing');
  assert.strictEqual(checkGuardRes.json.existing['k-diff-source'], false, 'different source item at same path must not count as existing');
  assert.strictEqual(checkGuardRes.json.existing.k1, true, 'exact same item must still dedupe');

  // Same content is skipped
  const second = await request(uploadUrl, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' },
    body: content,
  });
  assert.strictEqual(second.status, 200);
  assert.strictEqual(second.json.skipped, true, 'same content is skipped');

  // Strict cross-type/cross-folder deduplication: same file bytes uploaded with different key/folder/filename MUST NOT duplicate
  const crossDupUrl = `${base}/api/upload?name=${encodeURIComponent('notes-copy.pdf')}&category=pdf&sub=Download&device=TestPhone&modified=999999&key=k-picked-dup`;
  const crossDup = await request(crossDupUrl, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' },
    body: content,
  });
  assert.strictEqual(crossDup.status, 200);
  assert.strictEqual(crossDup.json.skipped, true, 'same content across folders/names must be skipped');
  assert.strictEqual(crossDup.json.duplicate, true, 'duplicate flag must be true');
  assert.strictEqual(fs.existsSync(path.join(dir, 'TestPhone', 'pdf', 'Download', 'notes-copy.pdf')), false, 'duplicate file must not be written');

  // Collision with different sourceKey keeps both files
  const collisionUrl = `${base}/api/upload?name=${encodeURIComponent('notes.txt')}&category=pdf&sub=Picked&device=TestPhone&modified=123999&key=k-other`;
  const collided = await request(collisionUrl, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' },
    body: Buffer.from('different file same name'),
  });
  assert.strictEqual(collided.status, 200);
  assert.strictEqual(collided.json.path, 'TestPhone/pdf/Picked/notes (2).txt');

  // Multi-device filter on /api/files (repeated device params)
  const otherDevUpload = await request(
    `${base}/api/upload?name=other-device.txt&category=pdf&sub=Picked&device=OtherPhone&modified=123998&key=k-other-dev`,
    {
      method: 'POST',
      headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' },
      body: Buffer.from('other device file'),
    }
  );
  assert.strictEqual(otherDevUpload.status, 200);
  const multiDevRes = await request(`${base}/api/files?device=TestPhone&device=OtherPhone`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(multiDevRes.status, 200);
  assert.strictEqual(multiDevRes.json.total, 3, 'both selected devices must be included');
  const singleDevRes = await request(`${base}/api/files?device=OtherPhone`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(singleDevRes.json.total, 1, 'single device filter must still work');

  // Multi-category filter on /api/files (repeated category params)
  const photoUpload = await request(
    `${base}/api/upload?name=photo-only.jpg&category=photo&sub=DCIM&device=OtherPhone&modified=123997&key=k-photo-only`,
    {
      method: 'POST',
      headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' },
      body: Buffer.from('photo bytes'),
    }
  );
  assert.strictEqual(photoUpload.status, 200);
  const pdfOnlyRes = await request(`${base}/api/files?category=pdf`, {
    headers: { 'x-device-token': token },
  });
  const multiCatRes = await request(`${base}/api/files?category=pdf&category=photo`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(
    multiCatRes.json.total,
    pdfOnlyRes.json.total + 1,
    'both selected categories must be included'
  );
  const singleCatRes = await request(`${base}/api/files?category=photo`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(singleCatRes.json.total, 1, 'single category filter must still work');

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

  // Path traversal blocked (both forward and backslashes)
  const traversalRes = await request(`${base}/api/download?path=${encodeURIComponent('../package.json')}`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(traversalRes.status, 403);
  const winTraversalRes = await request(`${base}/api/download?path=${encodeURIComponent('..\\package.json')}`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(winTraversalRes.status, 403);

  // Wrong pair code on /api/pair must fail even if valid device token is attached
  const badPairCodeRes = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'x-device-token': token, 'x-pair-code': '999999', 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-1', deviceName: 'Pixel Phone' }),
  });
  assert.strictEqual(badPairCodeRes.status, 401);

  // Delete moves file to .Trash
  const delRes = await request(`${base}/api/delete`, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'TestPhone/pdf/Picked/notes (2).txt' }),
  });
  assert.strictEqual(delRes.status, 200);
  assert.strictEqual(fs.existsSync(path.join(dir, 'TestPhone', 'pdf', 'Picked', 'notes (2).txt')), false);

  // Token harvest blocked: a paired device must not be able to pair as another
  // device and receive that device's token (which would survive revocation).
  const pair2Res = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-2', deviceName: 'Second Phone' }),
  });
  assert.strictEqual(pair2Res.status, 200, 'second device pair must succeed');
  const token2 = pair2Res.json.token;
  assert.ok(token2 && token2 !== token, 'second device gets its own token');

  const harvestRes = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'x-device-token': token2, 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-1', deviceName: 'Pixel Phone' }),
  });
  assert.strictEqual(harvestRes.status, 403, 'token-only pair for a different deviceId must be blocked');
  assert.notStrictEqual(harvestRes.json && harvestRes.json.token, token, 'harvest must not leak victim token');

  const ownRePairRes = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'x-device-token': token2, 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-2', deviceName: 'Second Phone' }),
  });
  assert.strictEqual(ownRePairRes.status, 200, 'token-only re-pair for own deviceId must still work');
  assert.strictEqual(ownRePairRes.json.token, token2, 'own re-pair returns the same token');

  // Delete safety: folders cannot be deleted via the phone API
  const delDirRes = await request(`${base}/api/delete`, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'TestPhone/pdf/Picked' }),
  });
  assert.strictEqual(delDirRes.status, 400, 'deleting a folder via /api/delete must be rejected');
  assert.strictEqual(fs.existsSync(savedPath), true, 'folder contents must survive a rejected folder delete');

  // Download safety: unindexed files (and trash contents) are not downloadable
  fs.writeFileSync(path.join(dir, 'not-indexed.txt'), 'SECRET');
  const secretRes = await request(`${base}/api/download?path=${encodeURIComponent('not-indexed.txt')}`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(secretRes.status, 404, 'unindexed file inside receiveDir must not be downloadable');

  // Backslash delete must clean the index entry (no ghost in list/stats)
  const bsUpload = await request(
    `${base}/api/upload?name=${encodeURIComponent('backslash.txt')}&category=pdf&sub=Picked&device=TestPhone&modified=222000&key=k-backslash`,
    { method: 'POST', headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' }, body: Buffer.from('backslash delete content') }
  );
  assert.strictEqual(bsUpload.status, 200);
  assert.strictEqual(bsUpload.json.skipped, false, 'fresh backslash.txt must be saved');
  const bsDel = await request(`${base}/api/delete`, {
    method: 'POST',
    headers: { 'x-device-token': token, 'content-type': 'application/json' },
    body: JSON.stringify({ path: 'TestPhone\\pdf\\Picked\\backslash.txt' }),
  });
  assert.strictEqual(bsDel.status, 200, 'backslash delete must succeed');
  assert.strictEqual(fs.existsSync(path.join(dir, 'TestPhone', 'pdf', 'Picked', 'backslash.txt')), false, 'file moved to trash');
  assert.strictEqual(
    server.listFilesLocal({}).files.some((f) => String(f.path).includes('backslash')),
    false,
    'backslash delete must not leave a ghost index entry'
  );

  // Trash contents stay on the PC only: not downloadable via the phone API
  const trashName = fs.readdirSync(path.join(dir, '.Trash')).find((n) => n.endsWith('backslash.txt'));
  assert.ok(trashName, 'deleted file must be present in .Trash on the PC');
  const trashDl = await request(`${base}/api/download?path=${encodeURIComponent(`.Trash/${trashName}`)}`, {
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(trashDl.status, 404, 'trash file must not be downloadable via the phone API');

  // Range/HEAD: partial content for seekable streaming downloads.
  const notesPath = encodeURIComponent('TestPhone/pdf/Picked/notes.txt');
  const rangeRes = await request(`${base}/api/download?path=${notesPath}`, {
    headers: { 'x-device-token': token, Range: 'bytes=2-5' },
  });
  assert.strictEqual(rangeRes.status, 206, 'valid range must return 206');
  assert.strictEqual(rangeRes.body, 'llo ', 'range must return only the requested slice');
  assert.strictEqual(rangeRes.headers['content-range'], 'bytes 2-5/12');
  assert.strictEqual(rangeRes.headers['accept-ranges'], 'bytes');
  const suffixRes = await request(`${base}/api/download?path=${notesPath}`, {
    headers: { 'x-device-token': token, Range: 'bytes=-4' },
  });
  assert.strictEqual(suffixRes.status, 206);
  assert.strictEqual(suffixRes.body, 'ckup', 'suffix range must return the file tail');
  const beyondRes = await request(`${base}/api/download?path=${notesPath}`, {
    headers: { 'x-device-token': token, Range: 'bytes=100-200' },
  });
  assert.strictEqual(beyondRes.status, 416, 'range beyond EOF must return 416');
  assert.strictEqual(beyondRes.headers['content-range'], 'bytes */12');
  const headRes = await request(`${base}/api/download?path=${notesPath}`, {
    method: 'HEAD',
    headers: { 'x-device-token': token },
  });
  assert.strictEqual(headRes.status, 200, 'HEAD must return 200');
  assert.strictEqual(headRes.headers['content-length'], '12', 'HEAD must report full length');
  assert.strictEqual(headRes.body, '', 'HEAD must have no body');

  // Index recovery: corrupt main index -> .bak fallback; corrupt both -> disk rebuild
  const srvBak = createBackupServer({
    receiveDir: dir,
    metaDir,
    port: 48960,
    pairCode: '123456',
    serverId: 'test-server-1',
    version: '0.2.0',
  });
  fs.writeFileSync(server.indexPath, '{broken json');
  await srvBak.start();
  assert.ok(
    srvBak.listFilesLocal({}).files.some((f) => f.path === 'TestPhone/pdf/Picked/notes.txt'),
    'bak fallback must recover indexed files when main index is corrupt'
  );
  await srvBak.stop();

  const srvRebuild = createBackupServer({
    receiveDir: dir,
    metaDir,
    port: 48970,
    pairCode: '123456',
    serverId: 'test-server-1',
    version: '0.2.0',
  });
  fs.writeFileSync(server.indexPath, '{broken again');
  fs.writeFileSync(`${server.indexPath}.bak`, '{broken bak');
  await srvRebuild.start();
  assert.ok(
    srvRebuild.listFilesLocal({}).files.some((f) => f.path === 'TestPhone/pdf/Picked/notes.txt'),
    'disk rebuild must recover files when both index copies are corrupt'
  );
  assert.strictEqual(
    srvRebuild.listFilesLocal({}).files.some((f) => String(f.path).startsWith('.Trash')),
    false,
    'trashed files must not be resurrected by disk rebuild'
  );
  await srvRebuild.stop();

  // Watermark dedupe loop: toggling the watermark may create at most one
  // extra versioned copy. A third upload of the same bytes must be skipped,
  // and a surviving copy must still dedupe if the first copy was removed.
  const wmDir = path.join(dir, 'TestPhone', 'photo', 'Picked');
  const wmUpload = (name, key) =>
    request(`${base}/api/upload?name=${encodeURIComponent(name)}&category=photo&sub=Picked&device=TestPhone&modified=555000&key=${key}`, {
      method: 'POST',
      headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' },
      body: Buffer.from('same-image-bytes'),
    });
  const wm1 = await wmUpload('wm-photo.jpg', 'wm-1');
  assert.strictEqual(wm1.json.skipped, false, 'first plain copy must be saved');
  server.setWatermarkEnabled(true);
  const wm2 = await wmUpload('wm-photo-copy.jpg', 'wm-2');
  assert.strictEqual(wm2.json.skipped, false, 'first watermarked copy may be created');
  const wm3 = await wmUpload('wm-photo-third.jpg', 'wm-3');
  assert.strictEqual(wm3.status, 200);
  assert.strictEqual(wm3.json.skipped, true, 'third upload of same bytes must be deduped (no copy loop)');
  assert.strictEqual(fs.existsSync(path.join(wmDir, 'wm-photo-third.jpg')), false, 'no third copy on disk');
  assert.strictEqual(fs.readdirSync(wmDir).filter((n) => n.startsWith('wm-photo')).length, 2, 'at most plain + watermarked copies');
  assert.deepStrictEqual(
    server.listFilesLocal({ q: 'wm-photo' }).files.map((f) => Number(f.watermarkVersion) || 0).sort(),
    [0, 1],
    'exactly one plain and one watermarked index entry'
  );
  // First (plain) copy removed from disk; the surviving watermarked copy
  // must still dedupe when the same bytes arrive with watermark off.
  fs.rmSync(path.join(wmDir, 'wm-photo.jpg'));
  server.setWatermarkEnabled(false);
  const wm4 = await wmUpload('wm-photo-fourth.jpg', 'wm-4');
  assert.strictEqual(wm4.json.skipped, true, 'surviving copy must dedupe even after first copy was removed');
  assert.strictEqual(fs.existsSync(path.join(wmDir, 'wm-photo-fourth.jpg')), false, 'no new copy after surviving-copy dedupe');

  // Overwrite protection: an untracked file placed by hand in the backup
  // folder must never be silently overwritten by an upload (saved as (2)).
  const pickedDir = path.join(dir, 'TestPhone', 'pdf', 'Picked');
  fs.writeFileSync(path.join(pickedDir, 'manual.txt'), 'user manual file');
  const manualUpload = await request(
    `${base}/api/upload?name=${encodeURIComponent('manual.txt')}&category=pdf&sub=Picked&device=TestPhone&modified=777000&key=k-manual`,
    { method: 'POST', headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' }, body: Buffer.from('phone version different') }
  );
  assert.strictEqual(manualUpload.status, 200);
  assert.strictEqual(manualUpload.json.path, 'TestPhone/pdf/Picked/manual (2).txt', 'untracked destination must get (2) name');
  assert.strictEqual(fs.readFileSync(path.join(pickedDir, 'manual.txt'), 'utf8'), 'user manual file', 'hand-placed file must survive');
  assert.strictEqual(fs.readFileSync(path.join(pickedDir, 'manual (2).txt'), 'utf8'), 'phone version different', 'upload saved alongside');

  // Same-source update still replaces in place (no (2) proliferation).
  const upd1 = await request(
    `${base}/api/upload?name=${encodeURIComponent('update.txt')}&category=pdf&sub=Picked&device=TestPhone&modified=888000&key=k-upd`,
    { method: 'POST', headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' }, body: Buffer.from('version-one') }
  );
  assert.strictEqual(upd1.json.path, 'TestPhone/pdf/Picked/update.txt');
  const upd2 = await request(
    `${base}/api/upload?name=${encodeURIComponent('update.txt')}&category=pdf&sub=Picked&device=TestPhone&modified=888500&key=k-upd`,
    { method: 'POST', headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' }, body: Buffer.from('version-two-longer') }
  );
  assert.strictEqual(upd2.json.path, 'TestPhone/pdf/Picked/update.txt', 'same-source update must stay in place');
  assert.strictEqual(fs.readFileSync(path.join(pickedDir, 'update.txt'), 'utf8'), 'version-two-longer');
  assert.strictEqual(fs.existsSync(path.join(pickedDir, 'update (2).txt')), false, 'no (2) copy for same-source update');

  // No-key uploads of different content must not overwrite each other.
  const nk1 = await request(
    `${base}/api/upload?name=${encodeURIComponent('nokey.txt')}&category=pdf&sub=Picked&device=TestPhone&modified=999000`,
    { method: 'POST', headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' }, body: Buffer.from('first-content') }
  );
  assert.strictEqual(nk1.json.path, 'TestPhone/pdf/Picked/nokey.txt');
  const nk2 = await request(
    `${base}/api/upload?name=${encodeURIComponent('nokey.txt')}&category=pdf&sub=Picked&device=TestPhone&modified=999500`,
    { method: 'POST', headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' }, body: Buffer.from('second-content-different') }
  );
  assert.strictEqual(nk2.json.path, 'TestPhone/pdf/Picked/nokey (2).txt', 'no-key different content must get (2) name');
  assert.strictEqual(fs.readFileSync(path.join(pickedDir, 'nokey.txt'), 'utf8'), 'first-content', 'first no-key file must survive');

  // Upload size limit: oversized uploads are rejected with 413 and leave
  // neither a saved file nor a temp file behind; normal small uploads pass.
  const limitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cloud-backup-limit-'));
  const srvLimit = createBackupServer({
    receiveDir: limitDir,
    metaDir,
    host: '127.0.0.1',
    port: 48980,
    pairCode: '123456',
    serverId: 'test-limit-1',
    version: '0.2.0',
    maxUploadBytes: 1024,
  });
  const limitState = await srvLimit.start();
  const limitBase = `http://127.0.0.1:${limitState.port}`;
  const limitPair = await request(`${limitBase}/api/pair`, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-limit', deviceName: 'Limit Phone' }),
  });
  assert.strictEqual(limitPair.status, 200, 'limit server pair must succeed');
  const bigUpload = await request(
    `${limitBase}/api/upload?name=${encodeURIComponent('big.bin')}&category=other&sub=Phone&device=TestPhone&modified=111000&key=k-big`,
    { method: 'POST', headers: { 'x-device-token': limitPair.json.token, 'content-type': 'application/octet-stream' }, body: Buffer.alloc(4096, 'x') }
  );
  assert.strictEqual(bigUpload.status, 413, 'upload over the configured limit must be rejected with 413');
  assert.strictEqual(fs.existsSync(path.join(limitDir, 'TestPhone', 'other', 'Phone', 'big.bin')), false, 'oversized file must not be saved');
  assert.strictEqual(
    fs.readdirSync(path.join(metaDir, 'tmp')).filter((n) => n.startsWith('.upload-')).length,
    0,
    'rejected upload must not leave temp files behind'
  );
  const smallUpload = await request(
    `${limitBase}/api/upload?name=${encodeURIComponent('small.txt')}&category=other&sub=Phone&device=TestPhone&modified=112000&key=k-small`,
    { method: 'POST', headers: { 'x-device-token': limitPair.json.token, 'content-type': 'application/octet-stream' }, body: Buffer.from('small-ok') }
  );
  assert.strictEqual(smallUpload.status, 200, 'upload under the limit must still succeed');
  assert.strictEqual(fs.readFileSync(path.join(limitDir, 'TestPhone', 'other', 'Phone', 'small.txt'), 'utf8'), 'small-ok');
  await srvLimit.stop();
  fs.rmSync(limitDir, { recursive: true, force: true });

  // Pair-code regeneration revokes previously issued device tokens.
  server.setPairCode('654321');
  const afterRegen = await request(`${base}/api/info`, { headers: { 'x-device-token': token } });
  assert.strictEqual(afterRegen.status, 401, 'old token must stop working after pair code regeneration');
  const regenPair = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'x-pair-code': '654321', 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-1', deviceName: 'Pixel Phone' }),
  });
  assert.strictEqual(regenPair.status, 200, 'pairing with the new code must work');
  const infoNew = await request(`${base}/api/info`, { headers: { 'x-device-token': regenPair.json.token } });
  assert.strictEqual(infoNew.status, 200, 'fresh token from new code must work');
  server.setPairCode('123456');

  // Device binding: uploads/checks carrying a deviceId must match the token's
  // device, and the folder is derived from the token record (client-supplied
  // device name is not trusted when deviceId is present).
  const pairA = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-a', deviceName: 'Phone A' }),
  });
  assert.strictEqual(pairA.status, 200, 'device A pair must succeed');
  const pairB = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-b', deviceName: 'Phone B' }),
  });
  assert.strictEqual(pairB.status, 200, 'device B pair must succeed');
  const tokenA = pairA.json.token;

  const crossUpload = await request(
    `${base}/api/upload?name=${encodeURIComponent('bound.txt')}&category=other&sub=Phone&device=${encodeURIComponent('Phone B')}&deviceId=dev-b&modified=700000&key=k-bound`,
    { method: 'POST', headers: { 'x-device-token': tokenA, 'content-type': 'application/octet-stream' }, body: Buffer.from('bound-content-55') }
  );
  assert.strictEqual(crossUpload.status, 403, 'upload with another device\'s deviceId must be rejected');

  const boundUpload = await request(
    `${base}/api/upload?name=${encodeURIComponent('bound.txt')}&category=other&sub=Phone&device=${encodeURIComponent('Phone B')}&deviceId=dev-a&modified=700000&key=k-bound`,
    { method: 'POST', headers: { 'x-device-token': tokenA, 'content-type': 'application/octet-stream' }, body: Buffer.from('bound-content-55') }
  );
  assert.strictEqual(boundUpload.status, 200, 'upload with own deviceId must succeed');
  assert.strictEqual(boundUpload.json.path, 'Phone A/other/Phone/bound.txt', 'folder must come from token record, not client-supplied name');

  const crossCheck = await request(`${base}/api/check`, {
    method: 'POST',
    headers: { 'x-device-token': tokenA, 'content-type': 'application/json' },
    body: JSON.stringify({ device: 'Phone B', deviceId: 'dev-b', items: [] }),
  });
  assert.strictEqual(crossCheck.status, 403, 'check with another device\'s deviceId must be rejected');

  const boundCheck = await request(`${base}/api/check`, {
    method: 'POST',
    headers: { 'x-device-token': tokenA, 'content-type': 'application/json' },
    body: JSON.stringify({
      device: 'Phone B',
      deviceId: 'dev-a',
      items: [{ key: 'k-bound', name: 'bound.txt', category: 'other', sub: 'Phone', size: Buffer.byteLength('bound-content-55'), modified: 700000 }],
    }),
  });
  assert.strictEqual(boundCheck.status, 200);
  assert.strictEqual(boundCheck.json.existing['k-bound'], true, 'check must find the file under the token-bound folder');

  // A legitimate folder literally named '..foo' must not be treated as
  // parent-directory traversal by download path resolution.
  const dotfooUpload = await request(
    `${base}/api/upload?name=${encodeURIComponent('dotfoo.txt')}&category=other&sub=Phone&device=${encodeURIComponent('..foo')}&modified=121000&key=k-dotfoo`,
    { method: 'POST', headers: { 'x-device-token': tokenA, 'content-type': 'application/octet-stream' }, body: Buffer.from('dotfoo-content') }
  );
  assert.strictEqual(dotfooUpload.status, 200, 'upload into ..foo folder must succeed');
  assert.strictEqual(dotfooUpload.json.path, '..foo/other/Phone/dotfoo.txt');
  const dotfooDl = await request(`${base}/api/download?path=${encodeURIComponent(dotfooUpload.json.path)}`, {
    headers: { 'x-device-token': tokenA },
  });
  assert.strictEqual(dotfooDl.status, 200, '..foo folder file must be downloadable');
  assert.strictEqual(dotfooDl.body, 'dotfoo-content');

  // Ghost reconcile: a file deleted from disk outside the app must not
  // keep showing up in file lists (local IPC or HTTP).
  const ghostUpload = await request(
    `${base}/api/upload?name=${encodeURIComponent('ghost.txt')}&category=other&sub=Phone&device=TestPhone&modified=131000&key=k-ghost`,
    { method: 'POST', headers: { 'x-device-token': tokenA, 'content-type': 'application/octet-stream' }, body: Buffer.from('ghost-content') }
  );
  assert.strictEqual(ghostUpload.status, 200);
  assert.strictEqual(server.listFilesLocal({ q: 'ghost' }).total, 1, 'ghost file listed before external delete');
  fs.rmSync(path.join(dir, 'TestPhone', 'other', 'Phone', 'ghost.txt'));
  assert.strictEqual(server.listFilesLocal({ q: 'ghost' }).total, 0, 'externally deleted file must disappear from local list');
  const ghostHttp = await request(`${base}/api/files?q=ghost`, { headers: { 'x-device-token': tokenA } });
  assert.strictEqual(ghostHttp.json.total, 0, 'externally deleted file must disappear from HTTP list');

  // Startup sweep: stale upload temp files are removed, other files kept.
  const staleTmp = path.join(metaDir, 'tmp', '.upload-stale-test.tmp');
  const keepTmp = path.join(metaDir, 'tmp', 'keep-me.txt');
  fs.writeFileSync(staleTmp, 'stale');
  fs.writeFileSync(keepTmp, 'keep');
  const srvSweep = createBackupServer({
    receiveDir: dir,
    metaDir,
    port: 48990,
    pairCode: '123456',
    serverId: 'test-server-1',
    version: '0.2.0',
  });
  await srvSweep.start();
  assert.strictEqual(fs.existsSync(staleTmp), false, 'stale upload temp must be swept at startup');
  assert.strictEqual(fs.existsSync(keepTmp), true, 'unrelated files in tmp dir must be kept');
  await srvSweep.stop();
  fs.rmSync(keepTmp, { force: true });

  // Revoke token
  server.revokeDevice('dev-1');
  const afterRevoke = await request(`${base}/api/info`, { headers: { 'x-device-token': token } });
  assert.strictEqual(afterRevoke.status, 401, 'revoked token must be rejected');

  // Folder change
  const nextDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-cloud-backup-next-'));
  const changed = await server.setReceiveDir(nextDir);
  assert.strictEqual(changed.receiveDir, path.resolve(nextDir));
  // Pair code alone no longer authorizes uploads: pair again for a token.
  const rePairRes = await request(`${base}/api/pair`, {
    method: 'POST',
    headers: { 'x-pair-code': '123456', 'content-type': 'application/json' },
    body: JSON.stringify({ deviceId: 'dev-1', deviceName: 'Pixel Phone' }),
  });
  assert.strictEqual(rePairRes.status, 200, 're-pair after revoke must succeed with the pair code');
  const moved = await request(uploadUrl, {
    method: 'POST',
    headers: { 'x-device-token': rePairRes.json.token, 'content-type': 'application/octet-stream' },
    body: Buffer.from('second folder'),
  });
  assert.strictEqual(moved.status, 200);
  assert.strictEqual(
    fs.readFileSync(path.join(nextDir, 'TestPhone', 'pdf', 'Picked', 'notes.txt'), 'utf8'),
    'second folder'
  );
  assert.strictEqual(fs.existsSync(path.join(dir, 'backup-index.json')), false, 'backup-index.json must not appear in backup folder');
  assert.strictEqual(fs.existsSync(path.join(dir, '.tmp')), false, '.tmp must not appear in backup folder');
  assert.strictEqual(fs.existsSync(path.join(nextDir, 'backup-index.json')), false, 'backup-index.json must not appear in next backup folder');
  assert.strictEqual(fs.existsSync(path.join(nextDir, '.tmp')), false, '.tmp must not appear in next backup folder');

  // Rate limiting after 5 wrong attempts
  for (let i = 0; i < 5; i += 1) {
    await request(`${base}/api/info`, { headers: { 'x-pair-code': '000000' } });
  }
  const limited = await request(`${base}/api/info`, { headers: { 'x-pair-code': '123456' } });
  assert.strictEqual(limited.status, 429, 'rate limit must trigger after repeated failures');

  // RouterPlus client: reads key from env, points at the RouterPlus API, no retry on quota
  await assert.rejects(
    () => routerPlus.summarizeBackupLibrary({ apiKey: '', stats: {} }),
    (err) => err.code === 'routerplus_not_configured'
  );
  let quotaCalls = 0;
  await assert.rejects(
    () =>
      routerPlus.summarizeBackupLibrary({
        apiKey: 'test-key',
        stats: { files: 0 },
        fetchImpl: async () => {
          quotaCalls += 1;
          return new Response(
            JSON.stringify({ error: { code: 'insufficient_quota', metadata: { error_type: 'insufficient_quota' } } }),
            { status: 429, headers: { 'x-request-id': 'req-quota', 'content-type': 'application/json' } }
          );
        },
      }),
    (err) =>
      err.code === 'insufficient_quota' &&
      err.status === 402 &&
      err.billingUrl === routerPlus.ROUTERPLUS_BILLING_URL
  );
  assert.strictEqual(quotaCalls, 1, 'insufficient_quota must not be retried');
  let seenUrl = '';
  let seenBody = null;
  const okResult = await routerPlus.chatCompletion({
    apiKey: 'test-key',
    messages: [{ role: 'user', content: 'hi' }],
    fetchImpl: async (url, init) => {
      seenUrl = url;
      seenBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          model: 'gpt-4o-mini',
          choices: [{ message: { content: 'hello' } }],
          usage: { cost: 0.00002 },
        }),
        { status: 200, headers: { 'x-request-id': 'req-ok', 'content-type': 'application/json' } }
      );
    },
  });
  assert.strictEqual(seenUrl, 'https://api.routerplus.com/v1/chat/completions');
  assert.strictEqual(seenBody.max_tokens, routerPlus.ROUTERPLUS_MAX_TOKENS);
  assert.strictEqual(okResult.text, 'hello');
  assert.strictEqual(okResult.requestId, 'req-ok');

  // Same phone, different deviceName on reconnect must reuse ONE folder:
  // the folder is fixed at first pairing (canonical device folder), never
  // re-derived from the (possibly renamed) display name.
  const stableDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-stable-folder-'));
  const stableMeta = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-stable-meta-'));
  const stableServer = createBackupServer({
    receiveDir: stableDir,
    metaDir: stableMeta,
    port: 48980,
    pairCode: '654321',
    serverId: 'stable-folder-test',
    version: 'test',
  });
  await stableServer.start();
  const stableBase = `http://127.0.0.1:${stableServer.port || 48980}`;
  const pairStable = async (deviceName) => {
    const res = await request(`${stableBase}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-pair-code': '654321' },
      body: JSON.stringify({ deviceId: 'dev-stable-1', deviceName }),
    });
    assert.strictEqual(res.status, 200, `stable pair failed for ${deviceName}: ${res.body}`);
    return res.json;
  };
  const uploadStable = async (token, device, name) => {
    const body = Buffer.from(`stable-${name}`);
    const res = await request(
      `${stableBase}/api/upload?name=${encodeURIComponent(name)}&category=photo&sub=DCIM&device=${encodeURIComponent(device)}&deviceId=dev-stable-1&key=k-${name}`,
      { method: 'POST', headers: { 'x-device-token': token, 'content-type': 'application/octet-stream' }, body }
    );
    assert.strictEqual(res.status, 200, `stable upload failed for ${name}: ${res.body}`);
    return res.json;
  };
  const firstPair = await pairStable('Oppo A55');
  assert.ok(firstPair.deviceFolder, 'pair must return the canonical device folder');
  const firstUpload = await uploadStable(firstPair.token, 'Oppo A55', 'one.jpg');
  assert.strictEqual(firstUpload.path, `${firstPair.deviceFolder}/photo/DCIM/one.jpg`, 'first upload must land in canonical folder');
  assert.ok(fs.existsSync(path.join(stableDir, firstPair.deviceFolder, 'photo', 'DCIM', 'one.jpg')), 'first file must exist in canonical folder');

  const secondPair = await pairStable('Vivo V2502');
  assert.strictEqual(secondPair.deviceFolder, firstPair.deviceFolder, 'reconnect with a different name must reuse the same folder');
  const secondUpload = await uploadStable(secondPair.token, 'Vivo V2502', 'two.jpg');
  assert.strictEqual(secondUpload.path, `${firstPair.deviceFolder}/photo/DCIM/two.jpg`, 'second upload must reuse canonical folder despite new name');
  assert.ok(fs.existsSync(path.join(stableDir, firstPair.deviceFolder, 'photo', 'DCIM', 'two.jpg')), 'second file must exist in canonical folder');
  assert.strictEqual(
    fs.existsSync(path.join(stableDir, 'Vivo V2502')),
    false,
    'renamed device must not create a second top-level folder'
  );
  assert.strictEqual(stableServer.listFilesLocal({}).total, 2, 'both stable uploads must be listed');
  await stableServer.stop();
  fs.rmSync(stableDir, { recursive: true, force: true });
  fs.rmSync(stableMeta, { recursive: true, force: true });

  await server.stop();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(nextDir, { recursive: true, force: true });
  fs.rmSync(metaDir, { recursive: true, force: true });
  console.log('server tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
