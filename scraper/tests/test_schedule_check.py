"""日程表の点検（check_schedule_events）のテスト。12/08 に実際に出た誤りを再現する。"""
import os
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from intelligence_collector import check_schedule_events

TODAY = date(2026, 12, 8)


def ev(start, end, name="リリー"):
    return {"character": name, "event": "ガチャ", "start_date": start, "end_date": end}


class ScheduleCheckTest(unittest.TestCase):
    def test_sane_rows_pass(self):
        self.assertEqual(check_schedule_events([ev("2026-11-12", "2026-12-01"), ev("2026-12-22", None)], TODAY), [])

    def test_wrong_year_is_flagged(self):
        w = check_schedule_events([ev("2025-11-12", "2026-12-21")], TODAY)
        self.assertTrue(any("古すぎる" in x for x in w))

    def test_empty_start_is_flagged(self):
        w = check_schedule_events([ev(None, "2026-12-21", "緋雪")], TODAY)
        self.assertEqual(len(w), 1)
        self.assertIn("開始日が空", w[0])

    def test_unannounced_character_is_not_flagged(self):
        self.assertEqual(check_schedule_events([ev(None, None, "エイプリル")], TODAY), [])

    def test_start_after_end_is_flagged(self):
        w = check_schedule_events([ev("2026-12-25", "2026-12-21")], TODAY)
        self.assertTrue(any("より後" in x for x in w))

    def test_far_future_and_garbage(self):
        w = check_schedule_events([ev("2028-01-01", None), ev("12月下旬", None)], TODAY)
        self.assertTrue(any("1年以上先" in x for x in w))
        self.assertTrue(any("読めない" in x for x in w))


if __name__ == "__main__":
    unittest.main()
