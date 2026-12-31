#!/usr/bin/env bash
# Moves a host's repositories from the TOML policy files to atelier.ts in one
# sitting (atelier-mob2), one step per command, and goes back from any point:
#
#   ready     checks everything, takes each item over, saves what is installed
#   merge     merges the next repository of the list; run it until none is left
#   install   the new atelier, and `atelier trust` in every clone
#   server    the new atelier-server
#   push      each base that no forge merged
#   check     what the mission's host criterion asks
#   back      the released build, and each conversion undone
#
# Run it as a copy outside every checkout, since a merge moves or deletes the
# file it came from. It reads ~/.cache/atelier-ts-sitting/repos, which the
# runner writes: one line per repository, in the order they merge, with its
# name, its clone, and the approved item branch in that clone. `-` for a branch
# is the notes vault, whose change is one commit made by hand. `atelier` comes
# last: the install builds from it, and only it merges through a forge.
#
# Every step stops at the first thing that is wrong and can be run again.
set -euo pipefail

state=~/.cache/atelier-ts-sitting
keep=~/.local/share/atelier/before-atelier-ts
service=~/.local/share/atelier-server
unit=~/.config/systemd/user/atelier-server.service
config=~/.config/atelier-server/config.toml
notes=.atelier/missions/atelier-a7yt/notes.md
toml='^\.atelier/(config|workflow)\.toml$|(^|/)atelier-component\.toml$'

stop() { echo "STOPPED: $*" >&2; exit 1; }

names=()
declare -A dir branch base
while read -r name d b || [ -n "$name" ]; do
  [ -n "$name" ] || continue
  names+=("$name"); dir[$name]=${d/#\~/$HOME}; branch[$name]=$b
  head=$(git -C "${dir[$name]}" symbolic-ref refs/remotes/origin/HEAD) || stop "$name: Git names no base in ${dir[$name]}"
  base[$name]=${head#refs/remotes/origin/}
done < "$state/repos"
[ "${names[-1]}" = atelier ] || stop "atelier must be the last line of $state/repos"

# Whether <ref> of <name> holds atelier.ts and none of the TOML files. The vault had an atelier.ts before.
converted() {
  local files
  files=$(git -C "${dir[$1]}" ls-tree -r --name-only "$2")
  grep -qx 'atelier\.ts' <<< "$files" && ! grep -qE "$toml" <<< "$files"
}
# The commit that took config.toml off the base of <name>.
conversion() { git -C "${dir[$1]}" log --first-parent -1 --format=%H --diff-filter=D "${base[$1]}" -- .atelier/config.toml; }
# The checkout that has the base of <name> out, if one has.
checkout() { git -C "${dir[$1]}" worktree list --porcelain | awk -v b="branch refs/heads/${base[$1]}" '/^worktree /{w=substr($0,10)} $0==b{print w}'; }
address() { python3 -I -c 'import sys, tomllib; print(tomllib.load(open(sys.argv[1], "rb")).get("listen", ["127.0.0.1:3780"])[0])' "$config"; }
ask() { curl -fsS --max-time 20 -H "Host: localhost" "http://$(address)/api/$1"; }
listing() { ask repos | jq -r '.repos[] | [.name, .slug, .error] | @tsv'; ask programs | jq -r '(.repos // [])[] | "programme source " + .'; }
same() { cmp -s ~/.local/bin/atelier "$keep/atelier" && cmp -s ~/.local/bin/atelier-server "$keep/atelier-server"; }

case ${1:-} in
ready)
  rm -f "$state/ready"
  [ "$(command -v atelier)" = ~/.local/bin/atelier ] || stop "the atelier on PATH is $(command -v atelier)"
  [ ! -e "$keep" ] || same || stop "$keep holds another build than the one installed"
  wrong=0
  no() { echo "  WRONG: $*"; wrong=1; }
  [ "$(awk '/^MemAvailable/{print int($2 / 1048576)}' /proc/meminfo)" -ge 3 ] || no "less than 3 GB of memory is available, for the checks and the build"
  [ "$(printf '%s\n' v24.11.0 "$(node -v)" | sort -V | head -1)" = v24.11.0 ] || no "node is $(node -v), and buildbook's checks need 24.11 or later"
  git -C "${dir[atelier]}" fetch -q origin
  named=$(git -C "${dir[atelier]}" show "origin/${base[atelier]}:$notes") || stop "$notes is not on the base"
  todo=()
  for r in "${names[@]}"; do
    b=${base[$r]} i=${branch[$r]##*/}
    git -C "${dir[$r]}" fetch -q origin
    if converted "$r" "$b"; then echo "$r: $b is converted already"; continue; fi
    echo "$r: ${branch[$r]} into $b"
    todo+=("$r")
    [ "$(git -C "${dir[$r]}" rev-parse "$b")" = "$(git -C "${dir[$r]}" rev-parse "origin/$b")" ] || no "$b and origin/$b differ"
    if [ "$i" = - ]; then
      grep -q '^- notes vault: a plain commit' <<< "$named" || no "notes.md has no line for the notes vault"
      continue
    fi
    [ "$r" = atelier ] || grep -qF -- "- \`$r\`: \`$i\`, approved in review " <<< "$named" || no "notes.md does not name $i as approved"
    git -C "${dir[$r]}" show-ref -q --verify "refs/heads/${branch[$r]}" || no "there is no branch ${branch[$r]}"
    w=$(checkout "$r")
    [ -z "$w" ] || [ -z "$(git -C "$w" status --porcelain --untracked-files=no)" ] || no "the checkout of $b, $w, has uncommitted changes"
  done
  [ $wrong = 0 ] || stop "nothing was changed"
  # Only an item's holder or its mission's lead may merge it. Its approval stays, and CI counts across a record's change.
  for r in ${todo[@]+"${todo[@]}"}; do
    [ "${branch[$r]}" != - ] || continue
    if said=$(cd "${dir[$r]}" && atelier start "${branch[$r]##*/}" 2>&1); then sed -n 1p <<< "$said"
    elif [[ $said == *"you already hold"* ]]; then echo "${branch[$r]##*/} is held by this thread already."
    else stop "$r: $said"; fi
  done
  for r in ${todo[@]+"${todo[@]}"}; do
    [ "${branch[$r]}" = - ] || (cd "${dir[$r]}" && atelier gate "${branch[$r]##*/}") || wrong=1
  done
  [ $wrong = 0 ] || stop "an item may not merge yet; nothing was merged"
  [ ${#todo[@]} -lt ${#names[@]} ] || listing | tee "$state/listing-before"
  if [ ! -e "$keep" ]; then
    rm -rf "$keep.new"; mkdir -p "$keep.new/service"
    cp ~/.local/bin/atelier ~/.local/bin/atelier-server "$keep.new/"
    (cd "$service" && cp atelier-server t3 notify-mail "$keep.new/service/")
    cp "$unit" "$keep.new/unit"
    mv "$keep.new" "$keep"
  fi
  touch "$state/ready"
  echo "Ready. The installed build is saved in $keep."
  ;;

merge)
  [ -e "$state/ready" ] || stop "run ready first, until it says so"
  same || stop "the new build is installed, and it cannot merge a conversion"
  for r in "${names[@]}"; do
    b=${base[$r]}
    if converted "$r" "$b"; then echo "$r: done"; continue; fi
    [ "${branch[$r]}" != - ] || stop "$r is next: its one commit is made on $b by hand, then run merge again"
    echo "$r: merging ${branch[$r]}"
    code=0
    (cd "${dir[$r]}" && atelier merge "${branch[$r]}") || code=$?
    converted "$r" "$b" || { echo "STOPPED at $r (exit $code): its base is not converted. Mend it and run merge again, or run back." >&2; exit $((code ? code : 1)); }
    left=$(for n in "${names[@]}"; do converted "$n" "${base[$n]}" || echo "$n"; done)
    echo "$r: converted. Next: ${left:-install}" | tr '\n' ' '; echo
    exit 0
  done
  echo "Every base is converted. Next: install"
  ;;

install)
  # With one base left behind, the new build would refuse that whole repository.
  for r in "${names[@]}"; do converted "$r" "${base[$r]}" || stop "$r: ${base[$r]} is not converted; nothing was installed"; done
  cd "${dir[atelier]}"
  git fetch -q origin
  [ "$(git branch --show-current)" = "${base[atelier]}" ] || git switch -q "${base[atelier]}"
  git merge -q --ff-only "origin/${base[atelier]}"
  [ "$(git rev-parse HEAD)" = "$(git rev-parse "origin/${base[atelier]}")" ] || stop "${base[atelier]} is ahead of its remote"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || stop "${dir[atelier]} has uncommitted changes"
  (cd ts && bun scripts/install.ts --prefix ~/.local)
  wrong=
  for r in "${names[@]}"; do echo "== $r"; (cd "${dir[$r]}" && atelier trust) || wrong="$wrong $r"; done
  [ -z "$wrong" ] || stop "not trusted:$wrong"
  ;;

server)
  # A [snapshots] table goes into the configuration before this, or needs another restart (atelier-94jg).
  "${dir[atelier]}/ts/service/install.sh" --no-build
  listing > "$state/listing-after"
  diff "$state/listing-before" "$state/listing-after" || stop "the server lists something else than before"
  cat "$state/listing-after"
  [ "$(ask repos | jq -r .built_from)" = "$(git -C "${dir[atelier]}" rev-parse HEAD)" ] || stop "the server was not built from ${dir[atelier]}'s commit"
  echo "The server is the new build, and lists what it listed before."
  ;;

push)
  # The hook passes only merges this clone made, so from here. worldcrafter's and lor's pushes deploy their live sites.
  wrong=
  for r in "${names[@]}"; do
    [ "$r" != atelier ] || continue
    echo "== $r"; git -C "${dir[$r]}" push origin "${base[$r]}" || wrong="$wrong $r"
  done
  [ -z "$wrong" ] || stop "not pushed:$wrong"
  ;;

check)
  wrong=
  cmp ~/.local/bin/atelier "${dir[atelier]}/ts/dist/atelier" || wrong=" the installed atelier"
  for r in "${names[@]}"; do
    b=${base[$r]} i=${branch[$r]##*/}
    echo "== $r"
    converted "$r" "$b" && converted "$r" "origin/$b" || wrong="$wrong $r (its base or its remote's)"
    # With --at, since the clone may have any commit checked out.
    (cd "${dir[$r]}" && atelier check --at "$b" && atelier status | sed -n 1p) || wrong="$wrong $r (check or status)"
    m=$(conversion "$r")
    records=$(git -C "${dir[$r]}" diff --name-only "$m^1" "$m" -- .atelier | grep -vE "$toml" || true)
    echo "records in ${m:0:12}: $(echo $records)"
    ! grep -vE "^\.atelier/items/$i/|^$" <<< "$records" || wrong="$wrong $r (records of other items)"
    [ "$i" != - ] || (cd "${dir[$r]}" && atelier eval 'Object.keys(inspect().workflows)') || wrong="$wrong $r (eval)"
  done
  [ -z "$wrong" ] || stop "wrong:$wrong"
  echo "Every repository is on atelier.ts, here and on its remote."
  ;;

back)
  if [ $# = 1 ]; then
    ! grep -q '^\[snapshots\]' "$config" || stop "take [snapshots] out of $config first: the released server refuses it"
    rm -f "$state/ready"
    if [ -e "$keep" ] && ! same; then
      for f in atelier atelier-server; do cp "$keep/$f" ~/.local/bin/$f.new; mv -f ~/.local/bin/$f.new ~/.local/bin/$f; done
      echo "The released build is installed again."
    fi
    if [ -e "$keep" ] && ! cmp -s "$service/atelier-server" "$keep/service/atelier-server"; then
      for f in atelier-server t3 notify-mail; do cp "$keep/service/$f" "$service/$f.new"; mv -f "$service/$f.new" "$service/$f"; done
      cp "$keep/unit" "$unit"
      systemctl --user daemon-reload
      systemctl --user restart atelier-server.service
      echo "The released server is started again."
    fi
    wrong=
    # Each in a process of its own, so that one that fails stops alone.
    for r in "${names[@]}"; do echo "== $r"; bash "$0" back "$r" || wrong="$wrong $r"; done
    [ -z "$wrong" ] || stop "not undone:$wrong. Mend each and run back again."
    echo "Every repository is on its TOML files."
    exit
  fi
  # One repository, by hand: the released merge cannot read a converted base, and the new one refuses a tree without atelier.ts.
  r=$2 b=${base[$2]}
  export ATELIER_SKIP="going back to the TOML policy files"
  git -C "${dir[$r]}" fetch -q origin
  if ! converted "$r" "$b" && ! converted "$r" "origin/$b"; then echo "Nothing to undo."; exit; fi
  w=$(checkout "$r")
  if [ -z "$w" ]; then
    w=$state/$r
    git -C "${dir[$r]}" worktree add -q "$w" "$b"
    trap 'cd / && git -C "${dir[$r]}" worktree remove "$w"' EXIT
  fi
  cd "$w"
  ! git merge-base --is-ancestor HEAD "origin/$b" || git merge -q --ff-only "origin/$b"
  if converted "$r" "$b"; then
    m=$(conversion "$r")
    merged=$(git rev-parse -q --verify "$m^2" || true)
    if [ "$(git rev-parse HEAD)" = "$m" ] && ! converted "$r" "origin/$b"; then
      # Never pushed, and nothing on top: drop it, and give the item its branch back.
      # Refreshed, or a file whose time alone changed counts as an edit --keep will not lose.
      git update-index -q --refresh || true
      git reset -q --keep "origin/$b"
      echo "Dropped ${m:0:12}, which was not pushed; $b is at origin/$b."
      if [ -n "$merged" ] && ! git show-ref -q --verify "refs/heads/${branch[$r]}"; then git branch -q "${branch[$r]}" "$merged"; echo "${branch[$r]} is back at ${merged:0:12}."; fi
    else
      git revert --no-commit ${merged:+-m 1} "$m"
      # The delivery records stay as they are.
      [ -z "$(git ls-tree HEAD .atelier/items)" ] || git checkout -q HEAD -- .atelier/items
      git commit -q -m "Go back to the TOML policy files" -m "Reverts $m, but not its records."
      echo "Reverted ${m:0:12}."
    fi
  fi
  [ "$(git rev-parse HEAD)" = "$(git rev-parse "origin/$b")" ] || git push origin "$b"
  # The released eval does not count the trust the new build wrote.
  [ "${branch[$r]}" != - ] || atelier trust
  atelier check
  ;;

*) sed -n '2,/^set /p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 2 ;;
esac
