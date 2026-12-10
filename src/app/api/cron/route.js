import { NextResponse } from 'next/server';
import { dispatchWorkflow, minutesSinceLastRun, patExpiry } from '@/lib/github';

// 外部の cron（cron-job.org）が毎時、鍵なしで POST する巡回の起動口（src/lib/write-guard.js の OPEN_CRON_PATHS）。
// POST のみを受け付ける。GET を残しておくと、クローラーやリンクプレビューが URL を踏むだけで収集が起動してしまう。
// 鍵が無いぶん、前の回から 40 分以内の起動は跳ね返す。第三者が何度叩いても、YouTube の割り当て
// （ほぼ毎時実行分ぴったり）を余計に使わせないため。画面の「今すぐ収集」は鍵つきの /api/trigger を使う。
const MIN_INTERVAL_MINUTES = 40;

export async function POST() {
  try {
    const since = await minutesSinceLastRun('update_trends.yml');
    if (since !== null && since < MIN_INTERVAL_MINUTES) {
      return NextResponse.json({
        success: true,
        skipped: true,
        pat_expires: await patExpiry(),
        message: `前の回から ${Math.round(since)} 分のため起動しませんでした（${MIN_INTERVAL_MINUTES} 分おき以上）`,
      });
    }

    await dispatchWorkflow('trigger-scraper', {
      source: 'Vercel-Cron-Hourly (POST)',
      timestamp: new Date().toISOString(),
    });

    console.log('✅ [Vercel Cron] Successfully forced GitHub Actions scraper run at:', new Date().toISOString());
    return NextResponse.json({
      success: true,
      message: 'Hourly Vercel Cron successfully triggered trend collector on GitHub Actions.',
      pat_expires: await patExpiry(),
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('CRON Trigger Exception:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
