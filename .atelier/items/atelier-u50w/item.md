---
schema: atelier.item
schema_version: 3
id: atelier-u50w
title: Have atelier-server send each repository's snapshot when its state changes
status: approved
mission: atelier-94jg
labels: []
priority: medium
blocked_by:
- atelier-vkxn
- atelier-fhxb
implementers:
- thread:delegated-task:command%3Amcp%3A4c660756-7c53-4737-a6f6-3a388126e820%3Adelegate-task%3A004f4000-4d6b-4a4c-8cad-ceadf9d891bf
- thread:delegated-task:command%3Amcp%3Aeba12731-72f7-4fa0-af9d-deb5dbccdb6f%3Adelegate-task%3A09f6bf85-d298-4b12-8899-e80231f978f9
ready: null
trivial: null
caused_by: null
created_at: 2026-12-31T07:50:18.638Z
---

## Goal

On the first host, a change to any tracked repository's state reaches the
receiver with nobody doing anything. `atelier snapshot --send` sends the
snapshot to the receiver a file on the host names, by the contract and
with the care `decisions.md`, 1, sets out. `atelier-server`, which already
fetches each repository on a timer and already starts a host command on
news, starts the sender for a repository whose refs differ from those of
its last successful send (`decisions.md`, 2). The server makes no request
and holds no token.

What this owes the Outcome: the **careful-send** and **on-change**
criteria. The lead checks **live** on the host after this merges and the
build is installed, and writes it in the mission's Result.

## Ready for review

- [x] The **careful-send** tests pass against local listeners.
- [x] The **on-change** tests pass, the one that holds the first request open included: the later state reaches the receiver with no third change and no two senders at once.
- [x] The host's file is outside every repository, is refused when it is readable by others, and no tracked file names a receiver.
- [x] `docs/architecture/server.md` says what the server starts and when, and that it sends nothing itself.

## Scope

In: the sender, the server's trigger and its configuration key, the
server's document, the host's file.

Out: the receiver; CI; any change to `merge`.

## Report

`atelier snapshot --send` (`ts/packages/cli/src/send.ts`) sends one
repository's snapshot to the receiver that a file on the host names.
`atelier-server` (`ts/packages/server/src/senders.ts`) starts it for a
repository whose refs differ from those of its last successful send. Nothing
has been sent to a real receiver, and nothing was installed.

### The sender

- **The file** is `~/.config/atelier/snapshot-receiver.toml`, or the one
  `ATELIER_SNAPSHOT_RECEIVER_FILE` names: `url`, and a `[headers]` table with
  any number of names and values. It is refused when others can read or write
  it, by the same mode bits as `cards-token.ts`, and when it or what it links
  to is inside a Git working tree, so "outside every repository" is checked
  and not only advised. A home directory that is itself a Git checkout is
  refused too.
- **Loopback is `127.0.0.0/8` and `[::1]`, as addresses.** `localhost` is
  refused: it is a name, and goes where the host's resolver says. `card`
  accepts it, and was left as it is.
- **A base address** may have a port, a path and one slash at its end. It must
  otherwise read back from the URL parser as it was written, which refuses
  `..`, `%2e%2e`, backslashes, tabs, `127.1`, a default port and capitals in
  the host in one rule. A user, query, fragment and empty segment are refused.
- **Headers** that the request sets or that change its framing are refused.
- **The request** is `node:http` or `node:https`. On Bun 1.5.0 its bytes held
  the file's headers and `Host`, `Content-Type`, `Content-Length` and
  `Connection`, and nothing else. Certificate checking is asked for in the
  call, because `NODE_TLS_REJECT_UNAUTHORIZED=0` would otherwise turn it off.
- **Limits:** 30 seconds for the whole exchange, 64 KiB of an answer, and no
  body read of any answer but a 200.
- **Messages** give the file, a status or an error code. They never quote the
  address, the file's contents, the answer or an error's text.
- **`--at` is refused with `--send`,** since the base alone would replace a
  fuller snapshot with one that shows no work on a branch.

### The trigger

- **The key** is `[snapshots]` `command`, shaped like `[notify]`. The server
  adds `--repo <directory>`. Without the table it starts nothing.
- **"Refs"** is the key the server's response cache already uses: `HEAD`,
  local and remote-tracking branches, and the clone's `atelier.*` settings. A
  branch switch in the served checkout therefore causes one send that was not
  needed. A changed remote URL alone causes none until a ref moves.
- **In memory only.** A restart sends each repository once.
- **One sender at a time across repositories.** One took 139 MB at its peak
  (summed PSS, on this repository) and about 2 seconds; the running server had
  peaked at 309 MB. Six at once would pass the unit's 1 GiB. The others wait in
  the order they were due, and start as each one ends, not at the next fetch.
- **Two minutes,** then the server kills the sender's process group, so the
  child that runs `atelier.ts` goes with it. A sender that hangs in one
  repository delays the others by at most that, which is under one interval.
- **The log** gives each reason once until a send succeeds, at most ten
  reasons of 500 characters, and then how many tries failed.

### What was run

Locally, one process at a time, from `ts/`: `bun run typecheck` (clean) and
each of these files whole, all passing: in `packages/cli/test`, `send` (10
tests), `snapshot` (10), `guidance` (6), `service-install` (9),
`public-files` (3), `dogfood` (7), `cli` (11) and `forms` (13); in
`packages/server/test`, `senders` (10), `config` (13), `news` (6), `desk`
(31), `restore` (8), `t3` (9) and `contract` (3).

- **careful-send** is `send.test.ts`. The listeners keep every byte: after a
  301, 302, 303, 307 and 308 the second had no connection, and so had the
  proxy that six variables named.
- **on-change** is "sending on change" in `senders.test.ts`, through the real
  sender. In the held test both snapshots carry one revision, and the branch's
  mission title tells them apart.
- 20 guards were added to the two `controls.ts`. Those scripts were not run
  here. A separate script removed each guard in a copy of `ts/`, and each made
  a named test fail. `bun test/controls.ts --texts` in `packages/cli` passes.
- `packages/server/src/main.ts` ran as a process with `[snapshots]`, a
  one-second fetch and a loopback receiver: one send at start, one after a
  branch was made, none in the next three seconds, and exit 0 on SIGTERM.

### Not tested

- The compiled executables, the unit under systemd and its memory cap. The
  build is CI's.
- A real receiver, and `https` to anything but a self-signed certificate on
  loopback, refused and then trusted through `NODE_EXTRA_CA_CERTS`.
- macOS.

### The second read, after approval

An advisory second reader attacked where the credential and the body can go.
The mission's lead ruled on what it found and assigned the fix handoff to
another thread, which took the item over for it.

Changed:

- **A base address with port 0 was accepted, and the request then went to port
  80 or 443 with the credential.** `readReceiver` now refuses it with the other
  spellings. The test of refused addresses holds four such addresses. It
  failed before the fix, and it opens no connection.
- **`NODE_EXTRA_CA_CERTS` and `SSL_CERT_FILE` add authorities the sender
  trusts,** while `NODE_TLS_REJECT_UNAUTHORIZED=0` is ignored as intended. That
  is the environment of the owner's own unit, so the code stays, and
  `ts/README.md`, "Sending it", now says so.

Kept as they are, with the lead's reasons:

- **A trusted project's code can put a header value into the sender's standard
  error, and so into the server's log,** because a failure while building the
  snapshot is printed with its own text. Code a clone trusts runs as the owner
  and can read the receiver file and send it anywhere by itself. Hiding its
  exception would protect nothing, and would cost the owner the one line that
  says why a repository's `atelier.ts` did not load. The sender's own messages
  still quote nothing of the file or the answer.
- **The file check does not look at the file's owner, at whether another user
  can replace its directories, or at a symbolic link's own location.** It
  checks what `cards-token.ts` checks for the server's own token. A file another
  user owns with mode 600 cannot be read at all, and the directory chain
  matters only on a host with other users writing under the owner's
  configuration directory.
- **An acknowledgement with fields beyond the three is accepted.** The sender
  requires the three, and that slug and revision match. Refusing an extra field
  would make every send fail the day the receiver adds one.

The second reader checked these, and they held:

- Ten redirect statuses, with and without a location, produced no connection
  to a second listener.
- None of the six proxy variables produced a connection to the proxy, for
  `http` and `https`.
- Slugs, and header names or values, that would change the host, port, path or
  framing were refused before any connection.
- A self-signed certificate and a wrong host name were refused.
- A request that got no answer exited 1 after 30 seconds.
