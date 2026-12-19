// R2/objectStorage 自测：本地 mock S3（独立重算 SigV4 验签）+ 上传链路 + 本地回退。
// 运行：npm run test:storage   （无需真实 R2 桶/密钥，全部用 mock 假值）
const assert = require('assert');
const crypto = require('crypto');
const http = require('http');
const fs = require('fs');
const path = require('path');

const MOCK_ACCESS_KEY = 'mock-' + crypto.randomBytes(8).toString('hex');
const MOCK_SECRET = crypto.randomBytes(24).toString('hex'); // 每跑随机生成，不硬编码假凭据
const REGION = 'auto';

// ---------- mock S3：按 SigV4 规范独立验签 ----------
const store = new Map(); // `${bucket}/${key}` -> { body, contentType }
let failMode = false;

const sha256Hex = (d) => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d, 'utf8').digest();
const uriEncode = (v) => encodeURIComponent(String(v)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const canonicalQuery = (params) => Object.keys(params).sort()
  .map((k) => `${uriEncode(k)}=${uriEncode(params[k])}`).join('&');
const expectedSignature = (canonicalRequest, amzDate) => {
  const dateStamp = amzDate.slice(0, 8);
  const scope = `${dateStamp}/${REGION}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${MOCK_SECRET}`, dateStamp), REGION), 's3'), 'aws4_request');
  return crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');
};

const verifyRequest = (req, url, body) => {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('AWS4-HMAC-SHA256 ')) {
    const parts = Object.fromEntries(auth.slice(17).split(', ').map((p) => {
      const i = p.indexOf('=');
      return [p.slice(0, i), p.slice(i + 1)];
    }));
    assert.ok(parts.Credential.startsWith(`${MOCK_ACCESS_KEY}/`), 'credential key mismatch');
    const signedHeaders = parts.SignedHeaders.split(';');
    const canonicalHeaders = signedHeaders
      .map((n) => `${n}:${String(req.headers[n] || '').trim()}\n`).join('');
    const queryParams = {};
    url.searchParams.forEach((v, k) => { queryParams[k] = v; });
    const payloadHash = req.headers['x-amz-content-sha256'];
    if (req.method === 'PUT') assert.strictEqual(payloadHash, sha256Hex(body), 'payload hash mismatch');
    const canonicalRequest = [
      req.method, url.pathname, canonicalQuery(queryParams),
      canonicalHeaders, parts.SignedHeaders, payloadHash
    ].join('\n');
    return parts.Signature === expectedSignature(canonicalRequest, req.headers['x-amz-date']);
  }
  // presigned query 鉴权
  const signature = url.searchParams.get('X-Amz-Signature');
  if (!signature) return false;
  const params = {};
  url.searchParams.forEach((v, k) => { if (k !== 'X-Amz-Signature') params[k] = v; });
  assert.ok(params['X-Amz-Credential'].startsWith(`${MOCK_ACCESS_KEY}/`), 'presign credential mismatch');
  const expires = parseInt(params['X-Amz-Expires'], 10);
  assert.ok(expires > 0 && expires <= 604800, 'presign expires out of range');
  const canonicalRequest = [
    req.method, url.pathname, canonicalQuery(params),
    `host:${req.headers.host}\n`, 'host', 'UNSIGNED-PAYLOAD'
  ].join('\n');
  return signature === expectedSignature(canonicalRequest, params['X-Amz-Date']);
};

const mockServer = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (failMode) { res.writeHead(500); return res.end('<Error><Code>InternalError</Code></Error>'); }
    let verified = false;
    try { verified = verifyRequest(req, url, body); } catch (e) { verified = false; }
    if (!verified) { res.writeHead(403); return res.end('<Error><Code>SignatureDoesNotMatch</Code></Error>'); }
    const [, bucket, ...keyParts] = url.pathname.split('/');
    const key = keyParts.map((s) => decodeURIComponent(s)).join('/');
    const storeKey = `${bucket}/${key}`;
    if (req.method === 'PUT') {
      store.set(storeKey, { body, contentType: req.headers['content-type'] });
      res.writeHead(200, { ETag: `"${sha256Hex(body).slice(0, 32)}"` });
      return res.end();
    }
    if (req.method === 'GET') {
      const obj = store.get(storeKey);
      if (!obj) { res.writeHead(404); return res.end('<Error><Code>NoSuchKey</Code></Error>'); }
      const disposition = url.searchParams.get('response-content-disposition');
      res.writeHead(200, {
        'Content-Type': obj.contentType || 'application/octet-stream',
        ...(disposition ? { 'Content-Disposition': disposition } : {})
      });
      return res.end(obj.body);
    }
    if (req.method === 'DELETE') {
      const existed = store.delete(storeKey);
      res.writeHead(existed ? 204 : 404);
      return res.end();
    }
    res.writeHead(405);
    return res.end();
  });
});

const setEnv = (endpoint) => {
  process.env.STORAGE_DRIVER = 's3';
  process.env.STORAGE_S3_ENDPOINT = endpoint;
  process.env.STORAGE_S3_BUCKET = 'habitlearner-media';
  process.env.STORAGE_S3_PRIVATE_BUCKET = 'habitlearner-private';
  process.env.STORAGE_S3_REGION = REGION;
  process.env.STORAGE_S3_ACCESS_KEY_ID = MOCK_ACCESS_KEY;
  process.env.STORAGE_S3_SECRET_ACCESS_KEY = MOCK_SECRET;
  process.env.STORAGE_PUBLIC_BASE_URL = 'https://media.example.com';
  process.env.STORAGE_PRESIGN_EXPIRES_SECONDS = '3600';
  process.env.STORAGE_FALLBACK_LOCAL = 'true';
  delete process.env.STORAGE_KEY_PREFIX;
};

(async () => {
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${mockServer.address().port}`;
  setEnv(endpoint);

  const objectStorage = require('../utils/objectStorage');
  const passed = [];
  const check = (name, fn) => Promise.resolve().then(fn).then(() => passed.push(name));

  // 1) SigV4 签名形状（固定时间，canonical request 精确核对）
  await check('SigV4 canonical request + authorization shape', () => {
    const cfg = objectStorage.getStorageConfig();
    const signed = objectStorage._internals.signRequest({
      cfg,
      method: 'PUT',
      url: new URL(`${endpoint}/habitlearner-media/images/a b.png`),
      headers: { 'content-type': 'image/png' },
      payloadHash: objectStorage._internals.sha256Hex('hello'),
      date: new Date('2026-12-17T00:00:00Z')
    });
    assert.ok(signed.canonicalRequest.startsWith('PUT\n/habitlearner-media/images/a%20b.png\n\n'));
    assert.ok(signed.canonicalRequest.includes('content-type:image/png\n'));
    assert.ok(signed.canonicalRequest.includes('x-amz-date:20261217T000000Z\n'));
    assert.match(signed.authorization, /^AWS4-HMAC-SHA256 Credential=mock-access-key-id\/20261217\/auto\/s3\/aws4_request, SignedHeaders=[^,]+, Signature=[0-9a-f]{64}$/);
  });

  // 2) 公开桶 put/get/delete 往返（mock 独立验签）
  await check('public put/get/delete roundtrip', async () => {
    const put = await objectStorage.putObject({
      key: 'images/2026/12/test.png', body: Buffer.from('fake-png-bytes'), contentType: 'image/png'
    });
    assert.strictEqual(put.url, 'https://media.example.com/images/2026/12/test.png');
    assert.strictEqual(put.bucket, 'habitlearner-media');
    assert.ok(put.etag);
    const got = await objectStorage.getObject('images/2026/12/test.png');
    assert.strictEqual(got.body.toString(), 'fake-png-bytes');
    assert.strictEqual(got.contentType, 'image/png');
    const del = await objectStorage.deleteObject(put.key);
    assert.strictEqual(del.deleted, true);
    assert.strictEqual(await objectStorage.getObject('images/2026/12/test.png'), null);
  });

  // 3) 私有文档：presigned GET 可用、无签名/篡改签名被拒
  await check('private put + presigned GET (unsigned/tampered rejected)', async () => {
    const put = await objectStorage.putObject({
      key: 'files/2026/12/secret.pdf', body: Buffer.from('%PDF-fake'),
      contentType: 'application/pdf', visibility: 'private'
    });
    assert.strictEqual(put.bucket, 'habitlearner-private');
    assert.strictEqual(put.publicUrl, null);
    assert.ok(put.url.includes('X-Amz-Signature='));
    assert.ok(!put.url.includes('media.example.com'));
    const okRes = await fetch(put.url);
    assert.strictEqual(okRes.status, 200);
    assert.strictEqual(await okRes.text(), '%PDF-fake');
    const unsigned = put.url.split('?')[0];
    assert.strictEqual((await fetch(unsigned)).status, 403);
    const tampered = put.url.replace(/X-Amz-Signature=[0-9a-f]+/, `X-Amz-Signature=${'0'.repeat(64)}`);
    assert.strictEqual((await fetch(tampered)).status, 403);
    // 带下载文件名的重签
    const dl = objectStorage.getPresignedUrl(put.key, { visibility: 'private', downloadFilename: '我的文档.pdf' });
    const dlRes = await fetch(dl);
    assert.strictEqual(dlRes.status, 200);
    assert.ok((dlRes.headers.get('content-disposition') || '').includes('attachment'));
    await objectStorage.deleteObject(put.key, { visibility: 'private' });
  });

  // 4) 安全护栏：博客公开桶禁用；私有对象不进已绑公开域名的桶
  await check('guards: yianji bucket forbidden, private needs private bucket', async () => {
    process.env.STORAGE_S3_BUCKET = 'yianji';
    await assert.rejects(
      () => objectStorage.putObject({ key: 'x.png', body: Buffer.from('x') }),
      /博客公开桶/
    );
    process.env.STORAGE_S3_BUCKET = 'habitlearner-media';
    delete process.env.STORAGE_S3_PRIVATE_BUCKET;
    await assert.rejects(
      () => objectStorage.putObject({ key: 'files/x.pdf', body: Buffer.from('x'), visibility: 'private' }),
      /STORAGE_S3_PRIVATE_BUCKET/
    );
    process.env.STORAGE_S3_PRIVATE_BUCKET = 'habitlearner-private';
  });

  // 5) 上传链路：express + multer 混合存储
  const express = require('express');
  const { imageUpload, fileUpload, uploadDir } = require('../utils/upload');
  const uploadController = require('../controllers/uploadController');
  const app = express();
  app.post('/image', imageUpload.single('file'), uploadController.uploadImage);
  app.post('/file', fileUpload.single('file'), uploadController.uploadFile);
  const appServer = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const appBase = `http://127.0.0.1:${appServer.address().port}`;
  const postFile = async (route, filename, type, content) => {
    const form = new FormData();
    form.append('file', new Blob([content], { type }), filename);
    const res = await fetch(`${appBase}${route}`, { method: 'POST', body: form });
    return { status: res.status, json: await res.json() };
  };

  await check('upload chain: image -> R2 public CDN url', async () => {
    const { status, json } = await postFile('/image', 'a.png', 'image/png', 'png-bytes');
    assert.strictEqual(status, 200, JSON.stringify(json));
    assert.strictEqual(json.data.storageDriver, 's3');
    assert.match(json.data.url, /^https:\/\/media\.example\.com\/images\/\d{4}\/\d{2}\/file-.+\.png$/);
    assert.strictEqual(json.data.isPublic, true);
    assert.ok(store.has(`habitlearner-media/${json.data.key}`));
  });

  await check('upload chain: document -> private bucket presigned url', async () => {
    const { status, json } = await postFile('/file', 'doc.pdf', 'application/pdf', '%PDF-doc');
    assert.strictEqual(status, 200, JSON.stringify(json));
    assert.strictEqual(json.data.storageDriver, 's3');
    assert.strictEqual(json.data.visibility, 'private');
    assert.strictEqual(json.data.isPublic, false);
    assert.strictEqual(json.data.publicUrl, '');
    assert.ok(json.data.url.includes('X-Amz-Signature='));
    assert.ok(json.data.key.startsWith('files/'));
    const dl = await fetch(json.data.url);
    assert.strictEqual(dl.status, 200);
    assert.strictEqual(await dl.text(), '%PDF-doc');
  });

  await check('upload chain: R2 500 -> local fallback', async () => {
    failMode = true;
    try {
      const { status, json } = await postFile('/image', 'b.png', 'image/png', 'fallback-bytes');
      assert.strictEqual(status, 200, JSON.stringify(json));
      assert.strictEqual(json.data.storageDriver, 'local-fallback');
      assert.match(json.data.url, /^\/uploads\/images\/file-.+\.png$/);
      const localPath = path.join(uploadDir, 'images', path.basename(json.data.url));
      assert.strictEqual(fs.readFileSync(localPath, 'utf8'), 'fallback-bytes');
      fs.unlinkSync(localPath);
    } finally {
      failMode = false;
    }
  });

  await check('upload chain: STORAGE_DRIVER=local -> local disk (legacy behavior)', async () => {
    process.env.STORAGE_DRIVER = 'local';
    try {
      const { status, json } = await postFile('/image', 'c.png', 'image/png', 'local-bytes');
      assert.strictEqual(status, 200, JSON.stringify(json));
      assert.strictEqual(json.data.storageDriver, 'local');
      assert.match(json.data.url, /^\/uploads\/images\/file-.+\.png$/);
      const localPath = path.join(uploadDir, 'images', path.basename(json.data.url));
      assert.strictEqual(fs.readFileSync(localPath, 'utf8'), 'local-bytes');
      fs.unlinkSync(localPath);
    } finally {
      process.env.STORAGE_DRIVER = 's3';
    }
  });

  appServer.close();
  mockServer.close();
  console.log(`\nobjectStorage self-test: ${passed.length} passed`);
  passed.forEach((name) => console.log(`  ✓ ${name}`));
})().catch((error) => {
  console.error('\nobjectStorage self-test FAILED:', error);
  process.exit(1);
});
