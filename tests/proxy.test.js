// 書き込み口の鍵（src/lib/write-guard.js）のテスト。
//   実行: npm test
// 守りたいのは「読み取りは開いたまま、書き込みは鍵が無ければ通さない」の2点。

import test from 'node:test';
import assert from 'node:assert/strict';
import { decideAccess, hasCredential } from '../src/lib/write-guard.js';

const SECRET = 'test-secret-value';
const prod = (req) => decideAccess({ secret: SECRET, production: true, ...req });

const WRITES = [['PUT', '/api/config'], ['DELETE', '/api/channels/abc'], ['PATCH', '/api/pickups'],
  ['PATCH', '/api/intelligence/abc'], ['POST', '/api/trigger'],
  ['PUT', '/api/intelligence_config'], ['POST', '/api/channels']];

test('読み取りは鍵なしで通る', () => {
  for (const pathname of ['/', '/pickups', '/api/videos', '/api/pickups', '/api/config']) {
    assert.equal(prod({ method: 'GET', pathname }), 'pass', pathname);
  }
});

test('書き込みは鍵が無いと止める', () => {
  for (const [method, pathname] of WRITES) {
    assert.equal(prod({ method, pathname }), 'deny', `${method} ${pathname}`);
  }
});

test('Cookie・Bearer・?key のどれかがあれば書き込める', () => {
  assert.equal(prod({ method: 'PUT', pathname: '/api/config', cookie: SECRET }), 'pass');
  assert.equal(prod({ method: 'POST', pathname: '/api/trigger', authorization: `Bearer ${SECRET}` }), 'pass');
  assert.equal(prod({ method: 'POST', pathname: '/api/trigger', key: SECRET }), 'pass');
});

test('違う鍵は通さない', () => {
  assert.equal(prod({ method: 'PUT', pathname: '/api/config', cookie: 'wrong' }), 'deny');
  assert.equal(prod({ method: 'PUT', pathname: '/api/config', authorization: 'Bearer wrong' }), 'deny');
});

test('本番で鍵が未設定なら書き込みを止め、読み取りは通す', () => {
  assert.equal(decideAccess({ method: 'PUT', pathname: '/api/config', production: true }), 'no-secret');
  assert.equal(decideAccess({ method: 'GET', pathname: '/api/videos', production: true }), 'pass');
});

test('手元の dev では鍵が未設定でも書き込める', () => {
  assert.equal(decideAccess({ method: 'PUT', pathname: '/api/config', production: false }), 'pass');
});

test('画面を正しい ?key= 付きで開いたときだけ Cookie を入れる', () => {
  assert.equal(prod({ method: 'GET', pathname: '/pickups', key: SECRET }), 'set-cookie');
  assert.equal(prod({ method: 'GET', pathname: '/pickups', key: 'wrong' }), 'pass');
});

test('外部 cron の起動口2つは鍵なしで通す（閉じると巡回が止まる。間引きは各ルート）', () => {
  for (const pathname of ['/api/cron', '/api/intelligence_cron']) {
    assert.equal(prod({ method: 'POST', pathname }), 'pass', pathname);
    assert.equal(decideAccess({ method: 'POST', pathname, production: true }), 'pass', `${pathname} 鍵未設定`);
  }
});

test('force を受けるかの判定は鍵の有無で決まる', () => {
  assert.equal(hasCredential({ key: SECRET, secret: SECRET }), true);
  assert.equal(hasCredential({ cookie: SECRET, secret: SECRET }), true);
  assert.equal(hasCredential({ key: 'wrong', secret: SECRET }), false);
  assert.equal(hasCredential({ key: undefined, secret: undefined }), false);
});
