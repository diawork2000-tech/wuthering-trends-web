import { NextResponse } from 'next/server';

// 個人専用ツールの書き込み口に鍵をかける（2026-12-08 オーナー決定）。
//
// 公開 URL を知られると、設定の上書き（PUT config）・チャンネルの削除（DELETE channels）・
// ピックアップの書き換え（PATCH）・巡回の起動（POST trigger/cron/intelligence_cron）を
// 誰でも行えた。巡回の起動は YouTube の割り当てと GitHub Actions の時間も使う。
//
// 鍵をかけるのは /api/ への書き込み（GET・HEAD・OPTIONS 以外）だけ。画面と読み取りは今までどおり開いておく。
// サイトの中身は公開リポジトリと同じ情報で、閲覧まで閉じると毎回の手間が増えるだけのため。
//
// 使い方（一度だけ）:
//   1. Vercel の環境変数に APP_SECRET を設定する（値はオーナーが決める。パスワードのような長い文字列）
//   2. ブラウザで https://<app>/?key=<APP_SECRET> を一度開く
//      → Cookie が入り、以降はいつも通り URL を開くだけで保存・削除・起動ができる
//   3. 外部から書き込み口を叩く場合は ?key=<APP_SECRET> か Authorization: Bearer <APP_SECRET> を付ける
//      （例外は外部の cron（cron-job.org）が叩く /api/cron と /api/intelligence_cron。鍵なしで受け、各ルートの間引きで守る。
//        ここに鍵をかけると巡回が止まる。2026-12-08 に実際に約35分止めた）
//
// APP_SECRET が無い本番では、書き込みを止める（開けたままにしない）。手元の npm run dev だけは素通しにする。

import { decideAccess } from './lib/write-guard.js';

const COOKIE_NAME = 'wt_access';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function proxy(request) {
  const secret = process.env.APP_SECRET;
  const url = request.nextUrl;
  const decision = decideAccess({
    method: request.method,
    pathname: url.pathname,
    key: url.searchParams.get('key'),
    cookie: request.cookies.get(COOKIE_NAME)?.value,
    authorization: request.headers.get('authorization'),
    secret,
    production: process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production',
  });

  if (decision === 'set-cookie') {
    const cleanUrl = url.clone();
    cleanUrl.searchParams.delete('key');
    const res = NextResponse.redirect(cleanUrl);
    res.cookies.set({
      name: COOKIE_NAME,
      value: secret,
      httpOnly: true,
      sameSite: 'lax', // 他のサイトから送られた書き込みには Cookie が付かない
      secure: url.protocol === 'https:',
      maxAge: ONE_YEAR_SECONDS,
      path: '/',
    });
    return res;
  }
  if (decision === 'no-secret') {
    return NextResponse.json(
      { error: '書き込みの鍵（APP_SECRET）がサイトに設定されていないため、保存・削除・起動を止めています' },
      { status: 503 },
    );
  }
  if (decision === 'deny') {
    return NextResponse.json(
      { error: '鍵が必要です。サイトを「?key=鍵」付きで一度開くと、以後はこのブラウザから操作できます' },
      { status: 401 },
    );
  }
  return NextResponse.next();
}

export const config = {
  // 静的アセットは素通し。
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
