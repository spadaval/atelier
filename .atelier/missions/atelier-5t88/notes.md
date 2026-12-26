# Notes

The lead's rulings and reshapings, newest last.

## 2026-12-26: atelier-uhu3 takes the installer's Bash 3.2 finding

The review of atelier-7am6 deferred one finding to atelier-uhu3: the
installer expands an empty `--repo` or `--root` list in a way Bash 3.2
refuses under `set -u`. atelier-uhu3 rewrites the same lines, so its
checklist now holds it, and names the installer test atelier-7am6 added as
the one to complete instead of writing a second.

## 2026-12-26: atelier-926l and atelier-7am6 ran side by side

Both were approved in round 1. atelier-7am6 merged first, and atelier-926l
then conflicted with it in the installer and one document, as the plan
allowed for. Its implementer merged master into it; a base merge after
approval needs no new review.
