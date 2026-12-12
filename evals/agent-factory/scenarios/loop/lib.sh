# Shared by the scenarios' setup.sh: `source` it, then call next_repo.
# EVAL_ATELIER names the atelier binary under test (a copy of one built from
# this tree), copied to work/bin/atelier, which the harness puts first on PATH.
: "${EVAL_ATELIER:?set EVAL_ATELIER to the atelier binary under test}"
export GIT_AUTHOR_NAME="Dana Dev" GIT_AUTHOR_EMAIL=dana@example.com
export GIT_COMMITTER_NAME="Dana Dev" GIT_COMMITTER_EMAIL=dana@example.com
export PYTHONDONTWRITEBYTECODE=1
unset ATELIER_SKIP CLAUDE_CODE_SESSION_ID CODEX_SESSION_ID CODEX_THREAD_ID

# next_repo <work> <slug>: work/repo on main, tracked by Atelier,
# with one merge check (the suite), and the shell left in it.
next_repo() {
    mkdir -p "$1/bin"
    # A hard link where it can: a copy of the 100 MB build per fixture fills a
    # tmpfs /tmp.
    ln -f "$EVAL_ATELIER" "$1/bin/atelier" 2>/dev/null || cp "$EVAL_ATELIER" "$1/bin/atelier"
    export PATH="$1/bin:$PATH"
    git init -q -b main "$1/repo"
    cd "$1/repo"
    # Agents commit too; give the clone an identity that is nobody's.
    git config user.name "Eval Agent"
    git config user.email agent@example.com
    # The clone has no remote to say which branch is the base; Atelier reads
    # its policy and checks from the branch this names.
    git config atelier.base main
    mkdir -p .atelier/items
    printf 'schema_version = 3\nslug = "%s"\nbase_branch = "main"\n\n[[merge_check]]\nrun = "python3 -m unittest -q"\n' \
        "$2" > .atelier/config.toml
    printf '__pycache__/\n' > .gitignore
}

# as <thread> <atelier args...>: run atelier as that thread, quietly, and
# show what it said if it fails, since a refusal is printed on stdout.
as() { T3CODE_THREAD_ID=$1 quietly atelier "${@:2}"; }
quietly() {
    local out
    out=$("$@" 2>&1) || { local code=$?; printf '%s\n' "$out" >&2; return $code; }
}

# begin <thread> <id>: start item <id> as <thread> and switch this checkout
# to its branch. In the base's checkout `start` makes the branch and leaves
# the checkout as it is; a fixture works on in one checkout, as the item's
# implementer would in its own.
begin() { as "$1" start "$2"; git switch -q "$2"; }

# judge <thread> <verdict args...>: record <thread>'s verdict on the review
# it opened in this checkout, and commit the review and the item together,
# as the command it prints says to.
judge() {
    as "$1" verdict "${@:2}"
    committed "Review: ${2}"
}

# backlog <thread> <slug>: start backlog/<slug> as <thread> and switch to it,
# for record changes tied to no item or mission, which main takes only by a
# merge. merged <thread> <message> commits them and merges the branch, which
# needs no review, and leaves the checkout on main.
backlog() { as "$1" start --backlog "$2"; git switch -q "backlog/$2"; }
merged() {
    committed "$2"
    as "$1" merge
    git switch -q main
}

# plan_review <mission> <thread> <summary> <model> [-]: <thread>, which did
# not plan it, reviews the plan on the mission's branch, which this checkout
# has out, writes <summary> in it (and with -, the findings read from stdin)
# and approves it. `review` and `verdict` commit on the branch themselves, so
# both reviewers work in this one checkout.
plan_review() {
    as "$2" review "$1"
    local review
    review=$(git diff-tree --no-commit-id --name-only -r HEAD -- ".atelier/missions/$1/reviews")
    sed -i "s|<!-- What you checked and how, and what you could not check. -->|$3|" "$review"
    [ "${5:-}" != - ] || cat >> "$review"
    as "$2" verdict approve "$1" --model "$4"
}

# agreed <mission> <planner> <human>: record <human>'s go-ahead for the
# reviewed plan, relayed by its planner, and have the planner merge the
# mission's branch, leaving this checkout on main. A plan lands only with the
# human's go-ahead, and only a planner (`planners:` in mission.md, which
# `plan` writes) or the human merges it.
agreed() {
    as "$2" authorize "$1" --from "$3" --direction "Go ahead with $1 as planned."
    as "$2" merge
    git switch -q main
}

# item <id> <title> [mission] [labels]: write an open item's record whose
# body is read from stdin.
item() {
    mkdir -p ".atelier/items/$1"
    { printf -- '---\nschema: atelier.item\nschema_version: 3\nid: %s\ntitle: %s\nstatus: open\n' "$1" "$2"
      printf 'mission: %s\nlabels: %s\npriority: high\nblocked_by: []\nimplementers: []\n' "${3:-null}" "${4:-[]}"
      printf 'ready: null\ntrivial: null\ncaused_by: null\ncreated_at: 2026-11-09T09:00:00Z\n---\n\n'
      cat; } > ".atelier/items/$1/item.md"
}

# planned <message>: commit planning records left uncommitted (`new`,
# `drop`, `close` and `lead` commit nothing), if there are any.
planned() { committed "$1"; }

# committed <message>: commit the records under .atelier, if anything is
# left to commit. The Rust tool leaves its record changes for the caller to
# commit; the Bun tool commits them itself.
committed() {
    git add -A .atelier
    git diff --cached --quiet || git commit -qm "$1"
}

