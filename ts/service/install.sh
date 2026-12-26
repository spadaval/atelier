#!/usr/bin/env bash
# Installs or updates atelier-server as a systemd user service on this host,
# from the clean checkout this script is in:
#
#   ts/service/install.sh [--no-build] [--caller <name>] [--repo <dir>]...
#                         [--root <dir>]... [--listen <address>]...
#
# It builds atelier-server, the Bun executable from ts/ (ts/scripts/build.ts),
# and, while desk/ is there, the web app (pnpm build). It copies them, the t3
# wrapper and notify-mail to ~/.local/share/atelier-server/, installs the unit
# as ~/.config/systemd/user/atelier-server.service, enables and restarts it,
# and checks that it answers with the commit it was built from.
#
# It writes ~/.config/atelier-server/config.toml only when there is none, and
# never edits one. A new one needs --caller, the name the human acts under,
# and at least one --repo, a repository to serve, or --root, a directory whose
# repositories it serves. It listens on 127.0.0.1:3780, and on each --listen
# address too (port 3780 where it names none).
#
# --no-build installs what ts/dist/ and desk/dist/ already hold, from any
# checkout, and leaves the web app out when desk/dist/ holds none.
#
# On a host that ran atelier-desk, the server's name until 0.13.0, it disables
# that unit if it is enabled, prints how to go back, and changes nothing else
# of it. docs/architecture/server.md explains each file and the move.
#
# It keeps to what Bash 3.2 reads: there, set -u refuses an empty array's
# "${a[@]}", so one that may be empty is written ${a[@]+"${a[@]}"}.
set -euo pipefail
usage() {
  echo "usage: $0 [--no-build] [--caller <name>] [--repo <dir>]... [--root <dir>]... [--listen <address>]..." >&2
  exit 2
}
build=yes
caller=
repos=()
roots=()
listen=("127.0.0.1:3780")
hosts=("localhost" "127.0.0.1")
while [ $# -gt 0 ]; do
  if [ "$1" = --no-build ]; then
    build=no
    shift
    continue
  fi
  [ $# -ge 2 ] && [ -n "$2" ] || usage
  case $1 in
    --caller) caller=$2 ;;
    --repo | --root)
      # Absolute, since the server reads a relative path from the
      # configuration's directory.
      dir=$(CDPATH='' cd -- "$2" 2>/dev/null && pwd) || { echo "$1 $2 is not a directory" >&2; exit 2; }
      if [ "$1" = --repo ]; then repos+=("$dir"); else roots+=("$dir"); fi
      ;;
    --listen)
      # As the configuration's listen and hosts spell it. A wildcard would
      # take the port loopback is already on, and serve every network.
      address=$(python3 -I -c '
import ipaddress, re, sys
m = re.fullmatch(r"(?:\[([0-9A-Fa-f:]+)\]|([0-9.]+))(?::([0-9]{1,5}))?|([0-9A-Fa-f:]+)", sys.argv[1])
try:
    ip = ipaddress.ip_address(m and (m[1] or m[2] or m[4]))
except ValueError:
    sys.exit(1)
port = int(m[3] or 3780)
if ip.is_unspecified or not 0 < port < 65536:
    sys.exit(1)
host = "[%s]" % ip if ip.version == 6 else str(ip)
print("%s:%d" % (host, port))' "$2") || { echo "--listen $2 is not one address of this host, such as 192.0.2.10 or 192.0.2.10:3780" >&2; exit 2; }
      case " ${listen[*]} " in *" $address "*) ;; *) listen+=("$address") ;; esac
      host=${address%:*}
      case " ${hosts[*]} " in *" $host "*) ;; *) hosts+=("$host") ;; esac
      ;;
    *) usage ;;
  esac
  shift 2
done
here=$(cd "$(dirname "$0")" && pwd)
top=$(cd "$here/../.." && pwd)
share=$HOME/.local/share/atelier-server
config=$HOME/.config/atelier-server/config.toml
old_config=$HOME/.config/atelier-desk/config.toml
unit=$HOME/.config/systemd/user/atelier-server.service
server=$top/ts/dist/atelier-server
app=$top/desk/dist

if [ "$build" = yes ]; then
  # The server reports the commit it was built from, which marks no change
  # that is not committed: build only from a clean checkout.
  if [ -n "$(git -C "$top" status --porcelain --untracked-files=no)" ]; then
    echo "$top has changes that are not committed; commit or stash them first" >&2
    exit 1
  fi
  commit=$(git -C "$top" rev-parse HEAD)
elif [ ! -f "$server" ]; then
  echo "--no-build found no $server: build it with bun run build in $top/ts" >&2
  exit 1
fi
if [ ! -e "$config" ] && { [ -z "$caller" ] || [ $((${#repos[@]} + ${#roots[@]})) = 0 ]; }; then
  echo "$config does not exist: give --caller <name>, the name the human acts under," \
    "and at least one --repo <dir> or --root <dir>, what it serves" >&2
  if [ -e "$old_config" ]; then
    echo "To keep serving what $old_config names, copy it there first (docs/upgrade.md)" >&2
  fi
  exit 2
fi
mkdir -p "$HOME/.cache/atelier-server/tmp" "$share" "$(dirname "$config")" "$(dirname "$unit")"
export TMPDIR=$HOME/.cache/atelier-server/tmp

if [ "$build" = yes ]; then
  echo "Building atelier-server at $commit"
  (cd "$top/ts" && bun install --frozen-lockfile && bun scripts/build.ts atelier-server)
  if [ -e "$top/desk/package.json" ]; then
    echo "Building the web app"
    (cd "$top/desk" && pnpm install --frozen-lockfile && pnpm build)
  else
    app=
  fi
elif [ ! -e "$app/index.html" ]; then
  app=
fi

echo "Installing into $share"
cp "$server" "$share/atelier-server.new"
mv -f "$share/atelier-server.new" "$share/atelier-server"
for tool in t3 notify-mail; do
  cp "$here/$tool" "$share/$tool.new"
  mv -f "$share/$tool.new" "$share/$tool"
done
if [ -n "$app" ]; then
  rm -rf "$share/app.new" "$share/app.old"
  cp -r "$app" "$share/app.new"
  [ ! -e "$share/app" ] || mv "$share/app" "$share/app.old"
  mv "$share/app.new" "$share/app"
  rm -rf "$share/app.old"
else
  echo "No built web app: installing the server alone"
fi

# Each argument as a TOML string.
toml_strings() {
  local value
  for value in "$@"; do
    printf '"%s"\n' "$(printf '%s' "$value" | sed 's/[\\"]/\\&/g')"
  done
}
# The arguments as the elements of a TOML array, one on each line.
toml_elements() {
  toml_strings "$@" | sed 's/.*/  &,/'
}

if [ ! -e "$config" ]; then
  app_line='# app = "~/.local/share/atelier-server/app"'
  [ -z "$app" ] || app_line=${app_line#\# }
  cat > "$config" <<EOF
# atelier-server's configuration on this host; docs/architecture/server.md,
# "Configuration", explains each key. Written by ts/service/install.sh,
# which never edits it.
caller = $(toml_strings "$caller")
# Repositories, each served under its directory name.
repos = [
$(toml_elements ${repos[@]+"${repos[@]}"})
]
# Directories whose child repositories are each served under their names.
roots = [
$(toml_elements ${roots[@]+"${roots[@]}"})
]
# Each repository's remote is fetched this often, in seconds.
fetch_seconds = 300
state = "~/.cache/atelier-server"
# The address the human opens it at, for the links it sends.
# url = "http://127.0.0.1:3780"
listen = [
$(toml_elements "${listen[@]}")
]
# The names a request may ask for it by, without the port. Add each name
# this host is opened under.
hosts = [
$(toml_elements "${hosts[@]}")
]
# The built web app, served beside the API.
$app_line
# T3 Code's desktop app frames the embedded Desk in its panel.
embed_origins = ["t3code://app"]

# Mail when a plan is proposed or merges, from the human's own account to
# itself. Off until they turn it on; the inbox lists the news either way.
# [notify]
# command = ["~/.local/share/atelier-server/notify-mail", "personal"]

[t3]
# The wrapper runs the t3 of the T3 Code version that is running.
command = "~/.local/share/atelier-server/t3"
url = "http://127.0.0.1:3773/mcp"
EOF
  echo "Wrote $config"
else
  echo "Kept $config"
  if [ $((${#repos[@]} + ${#roots[@]})) != 0 ] || [ ${#listen[@]} != 1 ]; then
    echo "--repo, --root and --listen change nothing in it: edit it instead" >&2
  fi
fi

cp "$here/atelier-server.service" "$unit"
systemctl --user daemon-reload
# atelier-desk.service, where this host has one. Starting the new unit stops
# it (Conflicts=); disabled too, only one of them starts at boot. How to go
# back is printed before the swap, so that a swap that fails leaves it said.
old_state=$(systemctl --user is-enabled atelier-desk.service 2>/dev/null) || true
case $old_state in
  '' | not-found) ;;
  *)
    if [ "$old_state" = enabled ]; then
      systemctl --user disable atelier-desk.service
    fi
    echo "atelier-server.service replaces atelier-desk.service, whose files are left as they were. To go back:"
    echo "  systemctl --user disable --now atelier-server.service"
    echo "  systemctl --user enable --now atelier-desk.service"
    ;;
esac
systemctl --user enable atelier-server.service
systemctl --user restart atelier-server.service

# The first loopback address it listens on.
address=$(python3 -I -c '
import sys, tomllib
listen = tomllib.load(open(sys.argv[1], "rb")).get("listen", ["127.0.0.1:3780"])
print(next((a for a in listen if a.startswith("127.")), listen[0]))' "$config")
# Whether the commit a server answered with is the installed one's. The
# build writes its commit into the executable, so an existing build, which
# --no-build installs without knowing its commit, must hold the one answered.
installed() {
  if [ "$build" = yes ]; then [ "$1" = "$commit" ]; else grep -aqF -- "$1" "$share/atelier-server"; fi
}
for _ in $(seq 1 30); do
  built=$(curl -fsS --max-time 10 -H "Host: localhost" "http://$address/api/repos" 2>/dev/null |
    python3 -I -c 'import json, sys; print(json.load(sys.stdin)["built_from"])' 2>/dev/null) || built=
  if [ -n "$built" ] && installed "$built"; then
    echo "atelier-server is running $built on $address and every address in $config"
    exit 0
  fi
  sleep 1
done
echo "atelier-server does not answer on $address with the commit it was built from" \
  "(it gave: ${built:-nothing}); see: journalctl --user -u atelier-server" >&2
exit 1
