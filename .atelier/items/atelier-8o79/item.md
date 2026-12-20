---
schema: atelier.item
schema_version: 3
id: atelier-8o79
title: Search and reopen ordinary Markdown at one approved root with bounded work
status: approved
mission: atelier-23pi
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3Acb81ca32-8291-421d-be79-d7b4dd104155
- mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T00:53:49.345Z
---

## Goal

Find the right saved Markdown draft in a single private workspace
without relying on Git's index or a remembered filename. The same
query must work as soon as a folder appears.

## Ready for review

- [x] Provide the pinned root and external grant primitives, admission limit and callback sequence in the [reader contract](../../missions/atelier-23pi/decisions.md#pinning-and-release). Demonstrate the same root handle before and after an open or scan, denied post-checks overriding domain errors, rejection of mount changes, and a responsive event loop. Cover the specified exclusions and omissions separately.
- [x] Exercise the search and guarded open in [the decisions](../../missions/atelier-23pi/decisions.md). Cover a duplicate title, H1 and filename fallback, a partial path, body text, CRLF, Unicode, an untracked ignored directory and a new nested directory.
- [x] Bound traversal, bytes, time, response size and concurrency. Return useful partial hits and explicit incomplete coverage without leaking excluded names. Demonstrate the limits with a repeatable synthetic measurement.
- [x] Reject unsafe roots, traversal, linked or moved components, child repositories, sensitive dot paths, hardlinks, special files and change during reads. Test directory replacement, rename, deletion and in-place save during search and open. Neither a stale digest nor a substituted path may open different content.
- [x] Verify no writes to either Git state or working files, execution of project configuration, persistence or network access. Document the trust boundary and shared descriptor/API changes. Pass relevant Bun tests, typecheck and repository checks.

## Scope

An opt-in read-only library for Linux. Use a caller-selected, already
authorized canonical root. Keep HTTP, grants, shared project discovery
and user interfaces out of this item.

## Report

Saved Markdown can now be searched and reopened under one authorized root,
including ignored/untracked notes and newly created folders, without Git,
project execution, persistence or network. `ProjectLibrary`, Desk, client and
external grant authority remain separate.

`PrivateNotesReader.search(root, query, authorize)` returns hits plus bounded
file/byte coverage; `open(root, path, digest, authorize)` returns exact UTF-8
saved text or a fixed error. A process-wide single slot follows proof and
metadata checks. Both callback phases hold the same root and ancestor handles;
post-check denial overrides invalid/stale/busy outcomes. Core checks key
metadata without reading key bytes. `pinPrivateFile`, `PrivateRoot`,
`PrivateDirectory`, `PrivateFile` and metadata comparators give the transport
item an anchored external-grant reader and key inspection API. The caller
owns grant authentication and external descriptor cleanup.

Linux `node:fs` descriptors, single-component no-follow opens, bigint fstat
metadata and `fdinfo` mount IDs protect ancestor identity and child mount
boundaries, including same-device mount changes. Enumeration is bounded
before sorting. An over-budget wide directory is omitted entirely because
a truncated kernel listing cannot supply a deterministic sorted prefix.
Reads yield in 64 KiB chunks; enumeration/processing yields every 32 steps.
Saved-byte digests include BOM and CRLF. Mutation tests discard inconsistent
files/subtrees and refuse substituted or stale open selections.

The [API and trust reference](../../../ts/README.md#private-saved-markdown-reader)
and [design record](../../../docs/design.md#saved-markdown-in-a-selected-private-root)
explain response shapes, descriptor ownership, matching, exclusions and
coverage. `vendor/` remains an explicit policy exclusion even when it holds
notes. No component watch change is needed: all new runtime/test/example
reads stay within `ts/` and existing checks acquire no external dependency.

Validation uses only public documentation and synthetic temporary trees.
The repeatable `bun examples/private-notes/run.ts` exercise searched 1,201
files and 6,291,636 bytes in 631 ms on Linux x64/Bun 1.5.0, found the expected
ignored draft, allowed 549 timer ticks and needed zero folder registrations.
A 100-file bound consumed 524,300 bytes with incomplete coverage. It also
checks same-title roots, crossed digest refusal, a new folder and saved edits.
Focused tests cover proof ordering, metadata-only key inspection, denial,
limits, omissions versus exclusions, file/directory/root/ancestor races,
mount IDs, descriptor lifetime, unchanged synthetic Git/working bytes and
non-Linux refusal. Core regression and repository-control validation passed
234 tests across 17 files before the final focused test addition. Typecheck
and frozen install passed; no builds were run. Final verification passed
all 21 focused tests (301 assertions),
`bun run typecheck`, `atelier check` (all records and three component
descriptors) and `git diff --check`. The timeout test advances a synthetic
clock at a known read, avoiding host-load timing assumptions.

Limits: the host refused user mount namespaces (`Operation not permitted`),
so mounted roots, child bind-mount IDs and mount changes were tested by
injecting synthetic `fdinfo`; no actual bind mount was exercised. Only Linux
x64 was available; ARM64 and actual macOS execution were not verified. There
is no atomic tree snapshot, and a digest proves content rather than lasting
inode identity between requests. An edit after final verification can race
release. The traversal time budget cannot cancel a blocked kernel call or
caller verifier; bounded mandatory final checks follow traversal. Filesystem
access may update atime. A later denial cannot retract delivered bytes.
These are documented limits, not hidden retries or skipped failure cases.

Two regressions failed before the review fix. With 25 bytes left for a
fresh scan, it now reads two 10-byte notes and stops at the third, even
when the last file would fit. Reducing `pathBytes` also limits the root
before either authorization callback (1-rerb.2). All 23 reader tests and
the full core and CLI control run (231 tests) passed after the change.
Typechecking and the fictional scan also passed.

### Responses

- 1-rerb.1: fixed in 914be6024ab36d4a89c870609d74d0ffd23e5d12
