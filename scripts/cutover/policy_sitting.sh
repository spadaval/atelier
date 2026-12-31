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
# name, its clone, and the approved item branch in that clone. `vault` is the
# notes vault: it has no items, so its branch is one commit on top of its base,
# and merging it is a fast-forward. `atelier` comes last: the install builds
# from it, and only it merges through a forge.
#
# Every step stops at the first thing that is wrong and can be run again.
set -euo pipefail

state=~/.cache/atelier-ts-sitting
keep=~/.local/share/atelier/before-atelier-ts
service=~/.local/share/atelier-server
unit=~/.config/systemd/user/atelier-server.service
config=~/.config/atelier-server/config.toml
notes=.atelier/missions/atelier-a7yt/notes.md
undo="Go back to the TOML policy files"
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
# Whether the released build cannot read <ref> of <name>, whatever else it holds.
lost() { ! git -C "${dir[$1]}" cat-file -e "$2:.atelier/config.toml" 2>/dev/null; }
# The commit that took config.toml off the base of <name>.
conversion() { git -C "${dir[$1]}" log --first-parent -1 --format=%H --diff-filter=D "${base[$1]}" -- .atelier/config.toml; }
# The checkout that has <branch> of <name> out, if one has.
checkout() { git -C "${dir[$1]}" worktree list --porcelain | awk -v b="branch refs/heads/$2" '/^worktree /{w=substr($0,10)} $0==b{print w}'; }
# Builds the atelier in <checkout> into the state directory, which installs nothing.
build() { (cd "$1/ts" && bun scripts/install.ts --prefix "$state/new"); }
# Whether that build can use <ref> of <name> as the base. It compares the base and the forge's remote that atelier.ts
# declares with Git's only at the base's tip, which `check --at` does not, so it is given a clone where <ref> is that.
loads() (
  b=${base[$1]} look=$state/look
  c=$(git -C "${dir[$1]}" rev-parse "$2^{commit}") || exit
  rm -rf "$look"
  git clone -q --shared --no-checkout --single-branch "${dir[$1]}" "$look" && cd "$look" || exit
  ! f=$(git -C "${dir[$1]}" config --local --get atelier.forge) || git config atelier.forge "$f" || exit
  git update-ref "refs/heads/$b" "$c" && git update-ref "refs/remotes/origin/$b" "$c" || exit
  git symbolic-ref refs/remotes/origin/HEAD "refs/remotes/origin/$b" || exit
  export ATELIER_TRUST_EXTENSIONS=1
  said=$("$state/new/bin/atelier" status 2>&1 && "$state/new/bin/atelier" check --at "$b" 2>&1) || { echo "$said"; exit 1; }
)
address() { python3 -I -c 'import sys, tomllib; print(tomllib.load(open(sys.argv[1], "rb")).get("listen", ["127.0.0.1:3780"])[0])' "$config"; }
ask() { curl -fsS --max-time 20 -H "Host: localhost" "http://$(address)/api/$1"; }
listing() { ask repos | jq -r '.repos[] | [.name, .slug, .error] | @tsv'; ask programs | jq -r '(.repos // [])[] | "programme source " + .'; }
# The commit the running server says it was built from; nothing where none answers.
running() { ask repos 2>/dev/null | jq -r .built_from 2>/dev/null || true; }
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
    if [ "$r" = vault ]; then grep -q '^- notes vault: a plain commit' <<< "$named" || no "notes.md has no line for the notes vault"
    else [ "$r" = atelier ] || grep -qF -- "- \`$r\`: \`$i\`, approved in review " <<< "$named" || no "notes.md does not name $i as approved"; fi
    git -C "${dir[$r]}" show-ref -q --verify "refs/heads/${branch[$r]}" || { no "there is no branch ${branch[$r]}"; continue; }
    converted "$r" "${branch[$r]}" || no "${branch[$r]} still has a TOML policy file, or no atelier.ts"
    only=()
    if [ "$r" = vault ]; then
      [ "$(git -C "${dir[$r]}" rev-parse "${branch[$r]}^")" = "$(git -C "${dir[$r]}" rev-parse "$b")" ] || no "${branch[$r]} is not one commit on top of $b"
      # Notes are always being written there. Only an edit to what the commit changes is in its way.
      mapfile -t only < <(git -C "${dir[$r]}" diff --name-only "$b" "${branch[$r]}")
    fi
    for x in "$b" "${branch[$r]}"; do
      w=$(checkout "$r" "$x")
      [ -z "$w" ] || [ -z "$(git -C "$w" status --porcelain --untracked-files=no -- ${only[@]+"${only[@]}"})" ] || no "the checkout of $x, $w, has uncommitted changes"
    done
  done
  [ $wrong = 0 ] || stop "nothing was changed"
  echo "Building the new atelier, to read each policy with."
  c=${branch[atelier]}; ! converted atelier "${base[atelier]}" || c=${base[atelier]}
  c=$(git -C "${dir[atelier]}" rev-parse "$c")
  rm -rf "$state/build"
  git clone -q --shared --no-checkout "${dir[atelier]}" "$state/build"
  git -C "$state/build" checkout -q --detach "$c"
  build "$state/build"
  for r in "${names[@]}"; do
    c=${branch[$r]}; ! converted "$r" "${base[$r]}" || c=${base[$r]}
    if loads "$r" "$c"; then echo "$r: the new build can use $c as ${base[$r]}"; else no "$r: the new build cannot use $c as ${base[$r]}"; fi
  done
  [ $wrong = 0 ] || stop "nothing was taken over or merged"
  # Only an item's holder or its mission's lead may merge it. Its approval stays, and CI counts across a record's change.
  for r in ${todo[@]+"${todo[@]}"}; do
    [ "$r" != vault ] || continue
    if said=$(cd "${dir[$r]}" && atelier start "${branch[$r]##*/}" 2>&1); then sed -n 1p <<< "$said"
    elif [[ $said == *"you already hold"* ]]; then echo "${branch[$r]##*/} is held by this thread already."
    else stop "$r: $said"; fi
  done
  for r in ${todo[@]+"${todo[@]}"}; do
    [ "$r" = vault ] || (cd "${dir[$r]}" && atelier gate "${branch[$r]##*/}") || wrong=1
  done
  [ $wrong = 0 ] || stop "an item may not merge yet; nothing was merged"
  [ ${#todo[@]} -lt ${#names[@]} ] || listing | tee "$state/listing-before"
  if [ ! -e "$keep" ]; then
    rm -rf "$keep.new"; mkdir -p "$keep.new/service"
    cp ~/.local/bin/atelier ~/.local/bin/atelier-server "$keep.new/"
    (cd "$service" && cp atelier-server t3 notify-mail "$keep.new/service/")
    cp "$unit" "$keep.new/unit"
    ask repos | jq -er .built_from > "$keep.new/built_from"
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
    echo "$r: merging ${branch[$r]}"
    code=0
    if [ "$r" != vault ]; then (cd "${dir[$r]}" && atelier merge "${branch[$r]}") || code=$?
    else
      w=$(checkout "$r" "$b")
      if [ -n "$w" ]; then git -C "$w" merge --ff-only "${branch[$r]}" || code=$?
      else git -C "${dir[$r]}" fetch . "refs/heads/${branch[$r]}:refs/heads/$b" || code=$?; fi
    fi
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
  wrong=
  build "${dir[atelier]}"
  for r in "${names[@]}"; do loads "$r" "${base[$r]}" || wrong="$wrong $r"; done
  [ -z "$wrong" ] || stop "the new build cannot use the base of:$wrong. Nothing was installed; run back"
  (cd ts && bun scripts/install.ts --prefix ~/.local)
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
    [ "$r" != vault ] || (cd "${dir[$r]}" && atelier eval 'Object.keys(inspect().workflows)') || wrong="$wrong $r (eval)"
  done
  [ -z "$wrong" ] || stop "wrong:$wrong"
  echo "Every repository is on atelier.ts, here and on its remote."
  ;;

back)
  if [ $# = 1 ]; then
    ! grep -q '^\[snapshots\]' "$config" || stop "take [snapshots] out of $config first: the released server refuses it"
    rm -f "$state/ready"
    wrong=
    if [ -e "$keep" ]; then
      for f in atelier atelier-server; do cp "$keep/$f" ~/.local/bin/$f.new; mv -f ~/.local/bin/$f.new ~/.local/bin/$f; done
      for f in atelier-server t3 notify-mail; do cp "$keep/service/$f" "$service/$f.new"; mv -f "$service/$f.new" "$service/$f"; done
      cp "$keep/unit" "$unit"
      echo "The released build is installed."
      # By what answers, not by the files, which are back before a restart that fails.
      old=$(cat "$keep/built_from")
      systemctl --user daemon-reload || wrong=" the server's unit"
      if [ "$(running)" != "$old" ] && systemctl --user restart atelier-server.service; then
        for _ in $(seq 30); do [ "$(running)" != "$old" ] || break; sleep 1; done
      fi
      now=$(running)
      if [ "$now" = "$old" ]; then echo "The released server answers, built from ${old:0:12}."
      else wrong="$wrong the server (it answers ${now:-nothing}, not $old; see journalctl --user -u atelier-server)"; fi
    fi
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
  if ! lost "$r" "$b" && ! lost "$r" "origin/$b"; then echo "Nothing to undo."; exit; fi
  w=$(checkout "$r" "$b")
  if [ -z "$w" ]; then
    w=$state/$r
    git -C "${dir[$r]}" worktree add -q "$w" "$b"
    trap 'cd / && git -C "${dir[$r]}" worktree remove "$w"' EXIT
  fi
  cd "$w"
  if lost "$r" "$b"; then
    m=$(conversion "$r")
    if [ "$(git rev-parse HEAD)" = "$m" ] && ! git merge-base --is-ancestor "$m" "origin/$b"; then
      # Never pushed, and nothing on top: drop it alone, and give the item its branch back.
      # Refreshed, or a file whose time alone changed counts as an edit --keep will not lose.
      merged=$(git rev-parse -q --verify "$m^2" || true)
      git update-index -q --refresh || true
      git reset -q --keep "$m^1"
      echo "Dropped ${m:0:12}, which was not pushed; $b is at $(git rev-parse --short=12 HEAD) again."
      if [ -n "$merged" ] && ! git show-ref -q --verify "refs/heads/${branch[$r]}"; then git branch -q "${branch[$r]}" "$merged"; echo "${branch[$r]} is back at ${merged:0:12}."; fi
    fi
  fi
  if lost "$r" "$b" || lost "$r" "origin/$b"; then
    # What is left to undo was pushed, or has something on top. Undoing it pushes the base, so nothing else may be on it.
    ! git merge-base --is-ancestor HEAD "origin/$b" || git merge -q --ff-only "origin/$b"
    m=$(conversion "$r")
    others=$(git log --first-parent --format='%H %h %s' "origin/$b..HEAD" | awk -v m="$m" -v s="$undo" '$1 != m && substr($0, length($1 $2) + 3) != s' | cut -d' ' -f2-)
    if [ -n "$others" ]; then
      echo "$others"
      to=$m; ! git merge-base --is-ancestor "$m" "origin/$b" || to=origin/$b
      stop "$b of $r has the commits above, which are not pushed and are not the conversion's; undoing it would push them. Keep them on a branch (git branch <name> $b), take them off $b (git reset --keep ${to:0:40}, where $b is checked out), and run back again"
    fi
    git merge-base --is-ancestor "origin/$b" HEAD || stop "$b of $r and origin/$b have parted, and $b has only an undoing that was not pushed. Put $b at origin/$b (git reset --keep origin/$b, where $b is checked out), and run back again"
    if lost "$r" "$b"; then
      merged=$(git rev-parse -q --verify "$m^2" || true)
      git revert --no-commit ${merged:+-m 1} "$m"
      # The delivery records stay as they are.
      [ -z "$(git ls-tree HEAD .atelier/items)" ] || git checkout -q HEAD -- .atelier/items
      git commit -q -m "$undo" -m "Reverts $m, but not its records."
      echo "Reverted ${m:0:12}."
    fi
    git push origin "$b"
  elif [ "$(git rev-parse HEAD)" != "$(git rev-parse "origin/$b")" ]; then
    echo "$b and origin/$b differ by other commits, which were left as they are:"
    git log --oneline "origin/$b...HEAD"
  fi
  # The released eval does not count the trust the new build wrote.
  [ "$r" != vault ] || atelier trust
  atelier check
  ;;

*) sed -n '2,/^set /p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 2 ;;
esac
