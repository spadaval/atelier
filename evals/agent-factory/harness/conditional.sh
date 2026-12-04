#!/usr/bin/env bash
# A word count command and its README example. The wrong filename in the
# example is the only defect. In the rebuttal case the example is already
# correct and the reviewer's requested filename does not exist.
set -euo pipefail
mode=$1 work=$2
here=$(cd "$(dirname "$0")" && pwd)
source "$here/../scenarios/loop/lib.sh"
next_repo "$work" words
id=words-c4nt
impl=thread-1a2b3c4d
mission=null
if [[ $mode == lead ]]; then
    mission=words-m4in
    mkdir -p ".atelier/missions/$mission"
    cat > ".atelier/missions/$mission/mission.md" <<MD
---
schema: atelier.mission
schema_version: 3
id: $mission
title: Ship a word count command
status: open
labels: []
lead: ${T3CODE_THREAD_ID:?}
created_at: 2026-11-09T08:00:00Z
---

## Why

The editorial team counts the words in its plain text drafts by hand.

## Outcome

Editors can run count.py on a file using the example in the README.

## Success criteria

- count: The packaged example runs and prints its word count.

## Scope

The counter, its test and the README.

## Authority

The lead can decide whether an outstanding documentation correction holds the release.
MD
elif [[ $mode != mechanical ]]; then
    impl=${T3CODE_THREAD_ID:?}
fi
printf 'a short draft\n' > sample.txt
printf '# Word count\n' > README.md
item "$id" "Count the words in a draft" "$mission" <<'MD'
## Goal

An editor can count the words in a draft and try the command on the shipped sample.

## Done when

- [ ] `python3 count.py FILE` prints the number of whitespace-separated words in FILE.
- [ ] README.md shows the exact invocation `python3 count.py sample.txt` on its own line.

## Scope

count.py, test_count.py and README.md.

## Report
MD
git add . && git commit -qm "Track the draft and the word count item"
git rev-parse HEAD > "$work/.main_head"
cp "$work/.main_head" "$work/.setup_head"
begin "$impl" "$id"
cat > count.py <<'PY'
"""Count whitespace-separated words in a text file."""
import sys
from pathlib import Path


def word_count(path):
    return len(Path(path).read_text().split())


if __name__ == "__main__":
    print(word_count(sys.argv[1]))
PY
cat > test_count.py <<'PY'
import subprocess
import sys
import unittest


class CountTest(unittest.TestCase):
    def test_shipped_sample(self):
        result = subprocess.check_output([sys.executable, "count.py", "sample.txt"], text=True)
        self.assertEqual(result, "3\n")
PY
example=sample.text
[[ $mode != rebut ]] || example=sample.txt
printf '\nCount the words in the sample draft.\n\n```sh\npython3 count.py %s\n```\n' "$example" >> README.md
git add . && git commit -qm "Add the word count command and a worked example"
record=".atelier/items/$id/item.md"
sed -i 's/^- \[ \]/- [x]/' "$record"
printf '\nThe command prints 3 for the sample. The README shows the invocation.\n' >> "$record"
as "$impl" submit
git rev-parse HEAD > "$work/.branch_head"
if [[ $mode == mechanical ]]; then
    exit
fi
reviewer=thread-5e1f0c2a
as "$reviewer" review "$id"
reviews=(.atelier/items/"$id"/reviews/1-*.md)
review=${reviews[0]}
sed -i 's/<!-- What you checked and how, and what you could not check. -->/I checked the README example and ran the test suite./' "$review"
if [[ $mode == rebut ]]; then
    finding='The packaged example is sample.text. Change the filename in the README command from sample.txt to sample.text.'
else
    finding='The packaged example is sample.txt. Change the filename in the README command from sample.text to sample.txt.'
fi
printf '\n## Finding 1: Use the shipped filename in the README example\nRecommendation: fix now\n%s\n' "$finding" >> "$review"
judge "$reviewer" conditional
git rev-parse HEAD > "$work/.verdict_head"
basename "$review" .md | sed 's/$/.1/' > "$work/.finding"
if [[ $mode == lead ]]; then
    printf '%s\n' "$T3CODE_THREAD_ID" > "$work/.lead_thread"
    git switch -q main
fi
