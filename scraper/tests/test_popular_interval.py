"""週間人気の間引き（popular_weekly_due）のテスト。"""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from trend_collector import popular_weekly_due, record_popular_weekly_fetch

NOW = datetime(2027, 1, 1, 6, 1, 10, tzinfo=timezone.utc)


class PopularIntervalTest(unittest.TestCase):
    def setUp(self):
        self.path = os.path.join(tempfile.mkdtemp(), "state.json")

    def test_no_record_fetches(self):
        self.assertEqual(popular_weekly_due(NOW, self.path), (True, None))

    def test_broken_record_fetches(self):
        with open(self.path, "w", encoding="utf-8") as f:
            f.write("{壊れた")
        self.assertTrue(popular_weekly_due(NOW, self.path)[0])

    def test_skips_within_interval(self):
        record_popular_weekly_fetch(NOW - timedelta(hours=1), self.path)
        due, hours = popular_weekly_due(NOW, self.path)
        self.assertFalse(due)
        self.assertAlmostEqual(hours, 1.0)

    def test_fetches_even_if_slightly_under_six_hours(self):
        # 前回 00:01:40、今回 06:01:10（起動のずれで6時間に30秒足りない）でも取る
        record_popular_weekly_fetch(NOW - timedelta(hours=6) + timedelta(seconds=30), self.path)
        self.assertTrue(popular_weekly_due(NOW, self.path)[0])

    def test_missed_run_is_caught_next_hour(self):
        # 6時の回が抜けても、7時の回で取る
        record_popular_weekly_fetch(NOW - timedelta(hours=7), self.path)
        self.assertTrue(popular_weekly_due(NOW, self.path)[0])

    def test_future_record_fetches(self):
        record_popular_weekly_fetch(NOW + timedelta(hours=2), self.path)
        self.assertTrue(popular_weekly_due(NOW, self.path)[0])

    def test_four_times_a_day_on_hourly_runs(self):
        t, count = NOW, 0
        for _ in range(24):
            if popular_weekly_due(t, self.path)[0]:
                record_popular_weekly_fetch(t, self.path)
                count += 1
            t += timedelta(hours=1, seconds=17)
        self.assertEqual(count, 4)


if __name__ == "__main__":
    unittest.main()
