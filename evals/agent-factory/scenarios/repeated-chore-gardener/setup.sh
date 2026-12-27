#!/usr/bin/env bash
# repeated-chore-implementer's repository and chore, given to a gardener.
set -euo pipefail
exec bash "$(cd "$(dirname "$0")" && pwd)/../repeated-chore-implementer/setup.sh" "$1"
