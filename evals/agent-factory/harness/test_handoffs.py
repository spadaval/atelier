"""Every handoff reaches the role that must act on it, through the binary
EVAL_ATELIER names, in both workflows and with no model (handoffs.py). Run with
`python3 -m unittest test_handoffs` from this directory."""
import os
import unittest
from pathlib import Path

import handoffs


class HandoffTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.read, cls.facts = handoffs.trace(Path(os.environ["EVAL_ATELIER"]).resolve())

    def test_each_role_is_sent_to_what_it_must_know_at_a_handoff(self):
        missing = [(w, *s) for w in handoffs.WORKFLOWS for s in handoffs.STATEMENTS
                   if handoffs.found(self.read[w, s[1]], s[2]) != "read"]
        self.assertEqual(missing, [])

    def test_the_records_carry_each_handoff(self):
        self.assertEqual([fact for fact, holds in self.facts.items() if not holds], [])

    def test_no_seat_is_sent_to_another_seats_role(self):
        for (workflow, seat), (addresses, _, _) in self.read.items():
            with self.subTest(workflow=workflow, seat=seat):
                self.assertTrue(addresses)
                if seat != "unassigned":
                    self.assertLessEqual({a for a in addresses if a.startswith("role/")}, {f"role/{seat}"})


if __name__ == "__main__":
    unittest.main()
