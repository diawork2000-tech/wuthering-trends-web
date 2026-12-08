// 書き込み口の鍵の判定（src/proxy.js から使う）。Next に依存しない形にして、npm test で確かめられるようにしている。

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// 外部の cron（cron-job.org）が鍵なしで叩いている巡回の起動口。ここを閉じると巡回が止まる（2026-12-08 に実害）。
// 鍵の代わりに、各ルートが「前の回から間もない起動」を跳ね返して、第三者に叩かれても回数が増えないようにしている。
export const OPEN_CRON_PATHS = new Set(['/api/cron', '/api/intelligence_cron']);

/** 鍵を持っているか（Cookie・Bearer・?key のどれか）。 */
export function hasCredential({ cookie, authorization, key, secret }) {
  if (!secret) return false;
  return cookie === secret || authorization === `Bearer ${secret}` || key === secret;
}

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
  if (!isWrite || OPEN_CRON_PATHS.has(pathname)) return 'pass';

  if (!secret) return production ? 'no-secret' : 'pass';

  return hasCredential({ cookie, authorization, key, secret }) ? 'pass' : 'deny';
}
