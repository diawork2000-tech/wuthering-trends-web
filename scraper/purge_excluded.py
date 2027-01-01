"""既に Notion に入ってしまった「本来除外されるべき動画」を後片付けするツール。

除外ワード判定は trend_collector.should_exclude をそのまま使うので、
config.json の除外ワードを増やしたあとに実行すれば過去分にも遡って適用できる。

使い方:
    python purge_excluded.py           # 確認のみ（何も消さない）
    python purge_excluded.py --apply   # 実際にアーカイブする

Notion の archived=true は「ゴミ箱に移す」操作で、30日間は Notion の UI から
復元できる。完全削除ではない。
"""

import os
import sys
import json
import time
import argparse
from datetime import datetime, timezone

import requests
from dotenv import load_dotenv

from trend_collector import should_exclude
from notion_utils import notion_request, query_database_all

if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))
load_dotenv(os.path.join(BASE_DIR, "../.env.local"))

NOTION_API_KEY = os.getenv("NOTION_API_KEY")
NOTION_DATABASE_ID = os.getenv("NOTION_DATABASE_ID")

HEADERS = {
    "Authorization": f"Bearer {NOTION_API_KEY}",
    "Content-Type": "application/json",
    "Notion-Version": "2022-06-28",
}


def load_exclude_words():
    with open(os.path.join(BASE_DIR, "config.json"), "r", encoding="utf-8") as f:
        return json.load(f).get("youtube", {}).get("exclude_words", [])


def fetch_all_pages():
    """データベース内の全ページを取得する。

    1万件の上限を越えてたどり、429（呼び出しが多すぎる）は待って再試行する共通の関数を使う。
    以前は自前で読んでいて、1万件で黙って止まり（動画DBは1万5千件超）、429 でも落ちていた
    （2027-01 時点で毎時の巡回の9割で落ちていた）。全部読めなかったら None を返す。
    """
    pages, complete = query_database_all(HEADERS, NOTION_DATABASE_ID)
    return pages if complete else None


STATE_PATH = os.path.join(BASE_DIR, "purge_excluded_state.json")


def words_key(words):
    return json.dumps(sorted(words), ensure_ascii=False)


def purge_due(now, words, state_path=STATE_PATH, interval_hours=20):
    """今回、全件を読んで後片づけするかを決める。戻り値は (するか, 理由)。

    新しく入る動画は収集の時点で除外ワードを当てているので、後片づけが要るのは
    主に「除外ワードを足したとき」。毎時 1万5千行を読み直すと Notion に断られ、
    ほかのセッションの読み取りも巻き込むので、ふだんは1日1回にする。
    除外ワードが前回と違えば、時間に関係なくすぐ走らせる。記録が読めなければ走らせる。
    """
    try:
        with open(state_path, "r", encoding="utf-8") as f:
            state = json.load(f)
        last = datetime.fromisoformat(state["last_success_at"])
        same_words = state.get("words") == words_key(words)
    except Exception:
        return True, "記録なし"
    if not same_words:
        return True, "除外ワードが変わった"
    hours = (now - last).total_seconds() / 3600
    if hours < 0 or hours >= interval_hours:
        return True, f"前回から {hours:.1f} 時間"
    return False, f"前回から {hours:.1f} 時間（{interval_hours} 時間おき）"


def record_purge(now, words, state_path=STATE_PATH):
    with open(state_path, "w", encoding="utf-8") as f:
        json.dump({"last_success_at": now.isoformat(), "words": words_key(words)}, f, ensure_ascii=False, indent=2)


# 人が判断を下した行。除外ワードに引っかかっても自動でアーカイブしない。
PROTECTED_STATUSES = {"制作中", "投稿済み", "見送り"}


def is_protected(page):
    """人の判断が入っている行かを判定する。

    採用チェック、または制作状況が未着手以外なら保護対象。
    除外ワードは機械判定であり、人が「これで作る」「これは作らない」と
    決めた記録を機械判定で消してはいけない。
    """
    props = page.get("properties", {})
    if props.get("採用", {}).get("checkbox"):
        return True, "採用済み"
    status = (props.get("制作状況", {}).get("select") or {}).get("name")
    if status in PROTECTED_STATUSES:
        return True, f"制作状況={status}"
    return False, ""


def read_props(page):
    props = page.get("properties", {})
    title = ""
    for key in props:
        if props[key].get("type") == "title" and props[key].get("title"):
            title = "".join(t.get("plain_text", "") for t in props[key]["title"])
            break
    category = (props.get("カテゴリ", {}).get("select") or {}).get("name", "")
    url = props.get("URL", {}).get("url") or ""
    return title, category, url


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--apply",
        action="store_true",
        help="実際にアーカイブする（付けない場合は確認のみ）",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=200,
        help="1回でアーカイブする上限件数（既定200）。想定外の大量削除を防ぐため",
    )
    parser.add_argument(
        "--daily",
        action="store_true",
        help="前回の成功から20時間たっていない回は何もしない（除外ワードが変わったときは走る）。毎時の巡回用",
    )
    args = parser.parse_args()

    if not NOTION_API_KEY or not NOTION_DATABASE_ID:
        print("NOTION_API_KEY / NOTION_DATABASE_ID が見つかりません。")
        return 1

    exclude_words = load_exclude_words()
    print(f"除外ワード: {exclude_words}\n")

    now = datetime.now(timezone.utc)
    if args.daily:
        due, reason = purge_due(now, exclude_words)
        if not due:
            print(f"今回は後片づけをしない回です（{reason}）。")
            return 0
        print(f"後片づけをします（{reason}）。")

    print("Notion データベースを走査中...")
    pages = fetch_all_pages()
    if pages is None:
        print("[中止] Notion の全件を読み切れませんでした。次の巡回でやり直します。")
        return 1
    print(f"  登録件数: {len(pages)} 件\n")

    hits = []
    protected = []
    for page in pages:
        title, category, url = read_props(page)
        if not (title and should_exclude(title, exclude_words)):
            continue
        guarded, reason = is_protected(page)
        if guarded:
            protected.append((title, reason))
            continue
        hits.append((page["id"], title, category, url))

    if protected:
        print(f"=== 除外ワードに該当するが、人の判断が入っているため保護: {len(protected)} 件 ===")
        for title, reason in protected:
            print(f"  [保護:{reason}] {title[:50]}")
        print()

    if not hits:
        print("除外対象に該当する動画はありませんでした。")
        if args.apply:
            record_purge(now, exclude_words)
        return 0

    print(f"=== 除外対象に該当: {len(hits)} 件 ===")
    for _, title, category, url in hits:
        print(f"  [{category}] {title}")
        print(f"      {url}")

    if not args.apply:
        print(f"\n確認のみのため、まだ何も削除していません。")
        print(f"実行するには: python purge_excluded.py --apply")
        return 0

    # 想定外の大量削除を防ぐ。除外ワードを1語足しただけで数百件が対象に
    # なることがあり、確認せずに走らせると取り返しがつかない。
    if len(hits) > args.limit:
        print(f"\n[中止] 対象が {len(hits)} 件あり、上限 {args.limit} 件を超えています。")
        print("       内容を確認したうえで --limit を明示的に指定してください。")
        return 1  # 記録しない。毎回この中止がログに出て、気づけるように

    print(f"\nアーカイブを実行します...")
    audit_path = os.path.join(BASE_DIR, "purge_audit.log")
    stamp = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    ok = 0
    # 何を消したかを必ず残す。復元はNotionのゴミ箱から行うが、
    # 「何が消えたのか」はここを見ないと後から分からない。
    with open(audit_path, "a", encoding="utf-8") as audit:
        audit.write(f"# {stamp} purge_excluded.py --apply 対象{len(hits)}件\n")
        for page_id, title, category, url in hits:
            res = notion_request(
                "PATCH",
                f"https://api.notion.com/v1/pages/{page_id}",
                HEADERS,
                json={"archived": True},
                timeout=10,
            )
            if res.status_code in (200, 201):
                ok += 1
                audit.write(f"{stamp}\tARCHIVED\t{page_id}\t{category}\t{title}\t{url}\n")
            else:
                print(f"  [失敗] {title[:40]} -> {res.status_code}")
                audit.write(f"{stamp}\tFAILED({res.status_code})\t{page_id}\t{category}\t{title}\t{url}\n")
            time.sleep(0.25)  # Notion のレート制限（3req/sec）回避

    if ok == len(hits):
        record_purge(now, exclude_words)
    print(f"\n完了: {ok} / {len(hits)} 件をアーカイブしました（30日間は復元可能）。")
    print(f"      記録: {audit_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
