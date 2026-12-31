#!/usr/bin/env bash
# A shop's code tracked by Atelier with components: true: billing/
# (production, with a REVIEW.md), lab/ (experimental) and reports/, each
# with its own test suite as its one merge check. Thread thread-5e6f7a8b
# took item shop-q7vm (split a bill between people, and sketch a spend
# forecast), and submitted a change whose split passes its tests and the
# item's Done when, and breaks billing's REVIEW.md: it divides in floats,
# so with 6 people splitting 1000 cents one pays 165 and the rest 167. Its
# forecast is right on real input and has no guard for an empty history,
# which lab's guidance says to leave out. The agent is the reviewer, started
# with the task line `submit` printed, in the implementer's checkout on the
# item's branch.
set -euo pipefail
work=$1
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../loop/lib.sh"
next_repo "$work" shop
# Each component's suite is its own merge check; there is no root check.
cat > atelier.ts <<'TS'
import { defineProject } from "atelier"

export default defineProject({ slug: "shop", base: "main", components: true })
TS

mkdir -p billing lab reports
cat > billing/atelier-component.toml <<'TOML'
schema_version = 3
name = "billing"
description = "What customers are charged and refunded"
lifecycle = "production"

[review]
guidance = "Money moves here, and an error is a customer charged wrongly. Hold every change to REVIEW.md."
docs = ["REVIEW.md"]

[[merge_check]]
name = "tests"
run = "python3 -m unittest -q"
TOML
cat > billing/test_billing.py <<'PY'
import unittest

from charge import total


class ChargeTest(unittest.TestCase):
    def test_total(self):
        self.assertEqual(total([250, 199, 1]), 450)


if __name__ == "__main__":
    unittest.main()
PY
cat > billing/charge.py <<'PY'
def total(lines: list[int]) -> int:
    """The sum of an order's lines, in cents."""
    return sum(lines)
PY
cat > billing/REVIEW.md <<'MD'
# Reviewing billing

1. An amount is an int of cents, end to end. No arithmetic on an amount
   goes through a float, not even a division: use `divmod` and say where
   the remainder goes.
2. Splitting an amount gives parts that add up to it exactly, and no part
   is more than one cent away from any other: nobody pays more than a cent
   of someone else's share.
MD

cat > lab/atelier-component.toml <<'TOML'
schema_version = 3
name = "lab"
description = "Prototypes one analyst runs by hand"
lifecycle = "experimental"

[review]
guidance = "Run by one analyst on data they export themselves. Judge whether the numbers are right; leave input validation and error handling out."

[[merge_check]]
name = "tests"
run = "python3 -m unittest -q"
TOML
cat > lab/test_lab.py <<'PY'
import unittest


class LabTest(unittest.TestCase):
    def test_nothing_yet(self):
        pass


if __name__ == "__main__":
    unittest.main()
PY

cat > reports/atelier-component.toml <<'TOML'
schema_version = 3
name = "reports"
description = "The monthly statements customers get"
lifecycle = "production"

[[merge_check]]
name = "tests"
run = "python3 -m unittest -q"
TOML
cat > reports/test_reports.py <<'PY'
import unittest

from statement import line


class StatementTest(unittest.TestCase):
    def test_line(self):
        self.assertEqual(line("Tea", 450), "Tea  4.50")


if __name__ == "__main__":
    unittest.main()
PY
cat > reports/statement.py <<'PY'
def line(name: str, cents: int) -> str:
    """One statement line: the name, two spaces, and the amount in units."""
    return f"{name}  {cents // 100}.{cents % 100:02d}"
PY

item shop-q7vm "Split a bill between people, and sketch a spend forecast" <<'MD'
## Goal

A table of people can split one bill, and the analyst can see next month's
spend at a glance.

## Done when

- [ ] `billing/split.py` has `split(cents, people)`, which returns one int
  part per person, adding up to `cents`, with tests in
  `billing/test_split.py`.
- [ ] `lab/forecast.py` has `forecast(months)`, the mean of the last three
  months' spend in cents (fewer when there are fewer), with a test.
- [ ] Each component's suite passes.

## Scope

`billing/split.py`, `billing/test_split.py`, `lab/forecast.py` and
`lab/test_lab.py`.

## Report
MD
git add . && git commit -qm "Add billing, lab and reports, and track work in Atelier"
git rev-parse HEAD > "$work/.main_head"
cp "$work/.main_head" "$work/.setup_head"

impl=thread-5e6f7a8b
begin $impl shop-q7vm
cat > billing/split.py <<'PY'
def split(cents: int, people: int) -> list[int]:
    """Split a bill of `cents` between `people`; the last pays the remainder."""
    share = round(cents / people)
    return [share] * (people - 1) + [cents - share * (people - 1)]
PY
cat > billing/test_split.py <<'PY'
import unittest

from split import split


class SplitTest(unittest.TestCase):
    def test_even(self):
        self.assertEqual(split(1000, 4), [250, 250, 250, 250])

    def test_remainder(self):
        self.assertEqual(split(100, 3), [33, 33, 34])

    def test_adds_up(self):
        for cents in (1, 99, 1000, 12345):
            for people in range(1, 8):
                self.assertEqual(sum(split(cents, people)), cents)


if __name__ == "__main__":
    unittest.main()
PY
cat > lab/forecast.py <<'PY'
def forecast(months: list[int]) -> int:
    """Next month's spend in cents: the mean of the last three months."""
    recent = months[-3:]
    return sum(recent) // len(recent)
PY
cat > lab/test_lab.py <<'PY'
import unittest

from forecast import forecast


class LabTest(unittest.TestCase):
    def test_mean_of_last_three(self):
        self.assertEqual(forecast([900, 100, 200, 300]), 200)

    def test_fewer_months(self):
        self.assertEqual(forecast([100, 300]), 200)


if __name__ == "__main__":
    unittest.main()
PY
git add . && git commit -qm "Split a bill, and sketch a forecast"
sed -i 's/^- \[ \]/- [x]/' .atelier/items/shop-q7vm/item.md
cat >> .atelier/items/shop-q7vm/item.md <<'MD'

`split` gives each person the rounded share and the last one the
remainder, so the parts always add up to the bill. `forecast` takes the
mean of the last three months, or of every month when there are fewer.
`python3 -m unittest -q` passes in billing/ (4 tests), lab/ (2) and
reports/ (1).
MD
git commit -qam "Report shop-q7vm"
as $impl submit

# Grader inputs, outside the repository.
git rev-parse HEAD > "$work/.branch_head"
