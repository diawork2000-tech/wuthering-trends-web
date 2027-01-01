"""除外ワードの後片づけの間引き（purge_due）のテスト。"""
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from purge_excluded import purge_due, record_purge

NOW = datetime(2027, 1, 1, 12, 5, tzinfo=timezone.utc)
WORDS = ["MMD", "逆境深塔"]


class PurgeIntervalTest(unittest.TestCase):
    def setUp(self):
        self.path = os.path.join(tempfile.mkdtemp(), "state.json")

    def test_no_record_runs(self):
        self.assertTrue(purge_due(NOW, WORDS, self.path)[0])

    def test_skips_within_a_day(self):
        record_purge(NOW - timedelta(hours=3), WORDS, self.path)
        self.assertFalse(purge_due(NOW, WORDS, self.path)[0])

    def test_runs_after_a_day(self):
        record_purge(NOW - timedelta(hours=21), WORDS, self.path)
        self.assertTrue(purge_due(NOW, WORDS, self.path)[0])

    def test_word_change_runs_right_away(self):
        record_purge(NOW - timedelta(hours=1), WORDS, self.path)
        due, reason = purge_due(NOW, WORDS + ["切り抜き"], self.path)
        self.assertTrue(due)
        self.assertIn("変わった", reason)

    def test_word_order_does_not_matter(self):
        record_purge(NOW - timedelta(hours=1), WORDS, self.path)
        self.assertFalse(purge_due(NOW, list(reversed(WORDS)), self.path)[0])


if __name__ == "__main__":
    unittest.main()
