---
schema: atelier.item
schema_version: 3
id: atelier-ca49
title: The snapshot receiver's address can be read without printing its secret headers
status: open
mission: null
labels: []
priority: medium
blocked_by: []
implementers: []
ready: null
trivial: null
caused_by: null
created_at: 2027-01-01T07:19:56.248Z
---

## Goal

An agent that needs to know where snapshots are sent can find out without a secret reaching its transcript.

Today the receiver's file, `~/.config/atelier/snapshot-receiver.toml`, holds the address and the secret request headers side by side. The only way to learn the address is to read the file, and on 1 January 2027 an agent doing that printed a live access token into its session: it masked the output with a pattern of its own that missed two lines. The token then had to be treated as exposed. The instruction "never print a key" did not prevent it, because the tool gives no way to ask for the harmless half.

## Ready for review

- One command prints what the receiver's file says without any header value: the address, the names of the headers, and whether the file is readable by others. Its output is safe to paste into a record.
- `atelier snapshot --send` refuses, naming the file, if the receiver's file can be read by anyone but its owner.
- The README's section on the receiver names that command as the way to look at the setup, and says not to print the file.
- A test fails if a header's value appears in the command's output, in an error message, or in `--json`.

## Scope

`ts/packages/cli/src/send.ts` reads the file (`receiverFile`). The sender in `atelier-server` reads the same file. No change to what is sent or to the file's format; splitting the secrets into a file of their own was considered and is not asked for, because one more file to keep private is not safer than one.
