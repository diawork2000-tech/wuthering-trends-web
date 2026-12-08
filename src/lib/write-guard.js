// 書き込み口の鍵の判定（src/proxy.js から使う）。Next に依存しない形にして、npm test で確かめられるようにしている。

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * @returns {'pass' | 'set-cookie' | 'deny' | 'no-secret'}
 *   pass       … そのまま通す
 *   set-cookie … 画面を正しい ?key= 付きで開いた。Cookie に移して URL から鍵を消す
 *   deny       … 鍵が無い・違う書き込み（401）
 *   no-secret  … 本番なのに APP_SECRET が未設定の書き込み（503。開けたままにしない）
 */
export function decideAccess({ method, pathname, key, cookie, authorization, secret, production }) {
  const isApi = pathname.startsWith('/api/');
  if (secret && !isApi && key === secret) return 'set-cookie';

  const isWrite = isApi && !READ_METHODS.has(String(method).toUpperCase());
  if (!isWrite) return 'pass';

  if (!secret) return production ? 'no-secret' : 'pass';

  if (cookie === secret || authorization === `Bearer ${secret}` || key === secret) return 'pass';
  return 'deny';
}
