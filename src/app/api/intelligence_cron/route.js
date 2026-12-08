import { NextResponse } from 'next/server';
import { dispatchWorkflow, minutesSinceLastRun } from '@/lib/github';
import { hasCredential } from '@/lib/write-guard';

// 外部の cron（cron-job.org）が15分おきに鍵なしで POST する巡回の起動口（src/lib/write-guard.js の OPEN_CRON_PATHS）。
// 外部 cron から叩く場合は HTTP メソッドを POST に設定すること。
// 鍵が無いぶん、前の回から 10 分以内の起動は跳ね返す（第三者に叩かれても回数が増えないように）。
const MIN_INTERVAL_MINUTES = 10;

export async function POST(request) {
  try {
    const url = new URL(request.url);
    // 画面の「今すぐ即時発掘」ボタンからは ?force=1 が付く。force は間隔ガードを飛ばして
    // Gemini の無料枠を使うので、鍵（APP_SECRET）を持つ呼び出しのときだけ受ける。
    const force = url.searchParams.get('force') === '1' && hasCredential({
      cookie: request.cookies.get('wt_access')?.value,
      authorization: request.headers.get('authorization'),
      key: url.searchParams.get('key'),
      secret: process.env.APP_SECRET,
    });

    if (!force) {
      const since = await minutesSinceLastRun('run_intelligence.yml');
      if (since !== null && since < MIN_INTERVAL_MINUTES) {
        return NextResponse.json({
          success: true,
          skipped: true,
          message: `前の回から ${Math.round(since)} 分のため起動しませんでした（${MIN_INTERVAL_MINUTES} 分おき以上）`,
        });
      }
    }

    await dispatchWorkflow('trigger-intelligence', {
      source: 'Vercel-Intelligence-Cron (POST)',
      force,
      timestamp: new Date().toISOString(),
    });

    console.log('✅ [Intelligence Cron] Successfully forced GitHub Actions run at:', new Date().toISOString());
    return NextResponse.json({
      success: true,
      message: 'High-speed Intelligence Cron successfully triggered topic generator on GitHub Actions.',
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('INTELLIGENCE CRON Trigger Exception:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
