#!/usr/bin/env bash
# Installs or updates the Desk as a systemd user service on this host, from
# the clean checkout this script is in:
#
#   desk/service/install.sh [--caller <name>] [--repo <dir>]... [--root <dir>]...
#
# It builds atelier-desk, the Bun executable from ts/ (bun run build's
# ts/scripts/build.ts), and the app (pnpm build), copies
# them, the t3 wrapper and notify-mail to ~/.local/share/atelier-desk/, writes
# ~/.config/atelier-desk/config.toml when it does not exist (which needs
# --caller, the name the human acts under, and at least one --repo, a
# repository to serve, or --root, a directory whose repositories it serves),
# installs the unit as
# ~/.config/systemd/user/atelier-desk.service, enables it and restarts it,
# and checks that it answers with the commit it was built from. It never
# overwrites an existing configuration. docs/architecture/desk.md, "Running
# it as a service", explains each file.
set -euo pipefail
usage() {
  echo "usage: $0 [--caller <name>] [--repo <dir>]... [--root <dir>]..." >&2
  exit 2
}
caller=
repos=()
roots=()
while [ $# -gt 0 ]; do
  [ $# -ge 2 ] && [ -n "$2" ] || usage
  case $1 in
    --caller) caller=$2 ;;
    --repo | --root)
      # Absolute, since the server reads a relative path from the
      # configuration's directory.
      dir=$(CDPATH='' cd -- "$2" 2>/dev/null && pwd) || { echo "$1 $2 is not a directory" >&2; exit 2; }
      if [ "$1" = --repo ]; then repos+=("$dir"); else roots+=("$dir"); fi
      ;;
    *) usage ;;
  esac
  shift 2
done
here=$(cd "$(dirname "$0")" && pwd)
top=$(cd "$here/../.." && pwd)
share=$HOME/.local/share/atelier-desk
config=$HOME/.config/atelier-desk/config.toml
unit=$HOME/.config/systemd/user/atelier-desk.service

# The server reports the commit it was built from, which marks no change
# that is not committed: build only from a clean checkout.
if [ -n "$(git -C "$top" status --porcelain --untracked-files=no)" ]; then
  echo "$top has changes that are not committed; commit or stash them first" >&2
  exit 1
fi
commit=$(git -C "$top" rev-parse HEAD)
if [ ! -e "$config" ] && { [ -z "$caller" ] || [ $((${#repos[@]} + ${#roots[@]})) = 0 ]; }; then
  echo "$config does not exist: give --caller <name>, the name the human acts under," \
    "and at least one --repo <dir> or --root <dir>, what the Desk serves" >&2
  exit 2
fi
mkdir -p "$HOME/.cache/atelier-desk/tmp" "$share" "$(dirname "$config")" "$(dirname "$unit")"
export TMPDIR=$HOME/.cache/atelier-desk/tmp

echo "Building atelier-desk at $commit"
(cd "$top/ts" && bun install --frozen-lockfile && bun scripts/build.ts atelier-desk)
echo "Building the app"
(cd "$top/desk" && pnpm install --frozen-lockfile && pnpm build)

echo "Installing into $share"
cp "$top/ts/dist/atelier-desk" "$share/atelier-desk.new"
mv -f "$share/atelier-desk.new" "$share/atelier-desk"
for tool in t3 notify-mail; do
  cp "$here/$tool" "$share/$tool.new"
  mv -f "$share/$tool.new" "$share/$tool"
done
rm -rf "$share/app.new" "$share/app.old"
cp -r "$top/desk/dist" "$share/app.new"
[ ! -e "$share/app" ] || mv "$share/app" "$share/app.old"
mv "$share/app.new" "$share/app"
rm -rf "$share/app.old"

# The arguments as the elements of a TOML array of strings, one on each line.
toml_strings() {
  local value
  for value in "$@"; do
    value=${value//\\/\\\\}
    printf '  "%s",\n' "${value//\"/\\\"}"
  done
}

if [ ! -e "$config" ]; then
  # This host's tailnet address and names, from tailscale itself.
  read -r ip dns host < <(tailscale status --json | python3 -I -c '
import json, sys
me = json.load(sys.stdin)["Self"]
ip = next(a for a in me["TailscaleIPs"] if ":" not in a)
print(ip, me["DNSName"].rstrip("."), me["HostName"])')
  cat > "$config" <<EOF
# The Desk's configuration on this host; docs/architecture/desk.md,
# "Running the server", explains each key. Written by
# desk/service/install.sh, which never overwrites it.
caller = "$caller"
# Repositories, each served under its directory name.
repos = [
$(toml_strings "${repos[@]}")
]
# Directories whose child repositories are each served under their names.
roots = [
$(toml_strings "${roots[@]}")
]
# Each repository's remote is fetched this often, in seconds.
fetch_seconds = 300
state = "~/.cache/atelier-desk"
url = "http://$dns:3780"
listen = ["127.0.0.1:3780", "$ip:3780"]
hosts = ["localhost", "127.0.0.1", "$ip", "$host", "$dns"]
app = "~/.local/share/atelier-desk/app"
# T3 Code's desktop app frames the embedded Desk in its panel.
embed_origins = ["t3code://app"]

# Mail when a plan is proposed or merges, from the human's own account to
# itself. Off until they turn it on; the inbox lists the news either way.
# [notify]
# command = ["~/.local/share/atelier-desk/notify-mail", "personal"]

[t3]
# The wrapper runs the t3 of the T3 Code version that is running.
command = "~/.local/share/atelier-desk/t3"
url = "http://127.0.0.1:3773/mcp"
EOF
  echo "Wrote $config"
else
  echo "Kept $config"
  if [ $((${#repos[@]} + ${#roots[@]})) != 0 ]; then
    echo "--repo and --root change nothing in it: edit it to serve other repositories" >&2
  fi
fi

cp "$here/atelier-desk.service" "$unit"
systemctl --user daemon-reload
systemctl --user enable atelier-desk.service
systemctl --user restart atelier-desk.service

# The first loopback address it listens on.
address=$(python3 -I -c '
import sys, tomllib
listen = tomllib.load(open(sys.argv[1], "rb")).get("listen", ["127.0.0.1:3780"])
print(next((a for a in listen if a.startswith("127.")), listen[0]))' "$config")
for _ in $(seq 1 30); do
  built=$(curl -fsS -H "Host: localhost" "http://$address/api/repos" 2>/dev/null |
    python3 -I -c 'import json, sys; print(json.load(sys.stdin)["built_from"])' 2>/dev/null) && break
  sleep 1
done
if [ "${built:-}" != "$commit" ]; then
  echo "atelier-desk does not answer on $address with $commit (it gave: ${built:-nothing});" \
    "see: journalctl --user -u atelier-desk" >&2
  exit 1
fi
echo "atelier-desk is running $commit on $address and every address in $config"
