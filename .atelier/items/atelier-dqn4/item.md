---
schema: atelier.item
schema_version: 3
id: atelier-dqn4
title: Let a local reader prove access without adding notes to shared search
status: changes_requested
mission: atelier-23pi
labels: []
priority: medium
blocked_by:
- atelier-8o79
implementers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3Afa9acf25-398a-4c2c-b9cd-39ba60ee7b6f
- mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-20T00:53:51.630Z
---

## Goal

Let a workspace client search and open a private note under a distinct,
revocable local grant. An address, a public Desk connection or access
to a shared project must reveal nothing about private matches.

## Ready for review

- [x] Follow the [wire contract](../../missions/atelier-23pi/decisions.md#reader-and-wire-contract). Verify grant fingerprints before touching a requested root. Check key metadata on the reader's held root without reading key bytes. Exercise in-flight withdrawal during a failed open, ambiguous fingerprints, and a private-only configuration.
- [x] Search and open both same-title repositories. Try crossed keys and hits. Compare ordinary Git search and shared Library results against a visible control and the ignored drafts in the same exercise.
- [x] Implement the separate loopback path, local read proof, request bounds and client types in [the decisions](../../missions/atelier-23pi/decisions.md). Absent configuration enables nothing. Check the authorization before reading a note and before returning data, including during in-flight revocation.
- [x] Over real HTTP search and open two independent synthetic workspaces. Prove that a bad or crossed proof, disabled or replaced grant, stale hit, untrusted socket, browser request, forwarded request or URL selector cannot reveal private data. Prior shared access still works. No shared operation, listing, public origin, error or log reveals a grant, query, hit or file.
- [x] Provide repeatable owner setup, check and rollback instructions with fake data. Cover filesystem permissions, key storage and rotation, machine trust, client disposal of results, bounds and remaining risks. Report implementation and verification tradeoffs.
- [x] Run transport and adjacent public and shared regression suites, the exercise, relevant descriptor checks, both typechecks and repository checks. Include an example consumer request and response without using a real private workspace.

## Scope

Extend Desk and its typed read contract. Reuse the bounded file reader.
No UI, remote service, broadening of Library grants, secrets in a URL,
indexer, write route or changes to the project search index.


## Report

Private saved-note reads now require an independent local proof. The separate
`POST /api/private-notes` route never adds a root to Desk discovery or shared
Library, and an absent `private_notes_file` grants nothing. A configuration
with only the private owner file is valid.

The external grant is bounded, pinned, owner-only and strictly parsed. Its
fingerprint is checked in constant time before the requested root is touched.
The complete file rejects duplicate fingerprints, invalid or overlapping roots,
symlink aliases and physical root aliases. It cannot live inside a granted tree,
including through a bind alias. The reader holds the same verified root across
both authorization callbacks; key bytes are never read by Desk. Withdrawal,
replacement, metadata changes and lost ancestors override successful reads,
invalid selections, failed opens and busy responses. Handles and the single
operation slot release on all tested exits.

The transport requires the actual loopback listener, an approved matching Host,
POST and strict bounded UTF-8 JSON. It rejects every Origin, forwarded header,
URL selector and extra field. All responses are no-store with no CORS, and
failures have only the fixed error code. Public listings and logs reveal no
private selectors, proofs, matches or saved bytes. The client contract is in
`desk/src/api/PrivateNotes.ts`, re-exported by the service's `api.ts`.

### Verification

- The combined focused run passed 109 tests across the private core reader,
  private transport, shared core Library, Desk Library, public Desk reads,
  configuration, literal client contracts and component dogfood suites. After
  adding the final physical grant-location alias check, the 18 private
  transport and client-contract tests passed again.
- `bun run typecheck` in `ts/` and `pnpm typecheck` in `desk/` passed.
  `atelier check` validated every record and all three descriptors, and
  `git diff --check` passed. Existing `ts/atelier-component.toml` already
  watches `desk/src/api/**`; the new fixture and exercise are within `ts/`.
  The descriptor dogfood suite checks the CI mapping and those watches.
- `bun examples/private-notes/desk.ts` made 30 real loopback HTTP requests
  on Linux x64 in 400 ms on the revised run. Two independent same-title checkouts
  yielded two private ignored drafts, eight searched files and 461 consumed
  bytes with complete coverage. Each matching hit opened, crossed keys failed
  with 404, crossed hits with valid proofs failed with 409, and a new folder
  needed no registration. Every shared Library operation and ordinary
  Git-aware search omitted the drafts. Both committed controls remained
  shared after withdrawal. Git index, refs, modes and saved bytes were
  unchanged by the read-only portion. The exercise deletes all fake data.
- `bun examples/private-notes/run.ts` searched 1,201 files and 6,291,636 bytes
  in 589 ms, with 460 timer ticks and complete coverage. The lowered file
  bound stopped at 100 files and 524,300 bytes with incomplete coverage;
  the lowered entry bound also reported incomplete coverage. Timings are
  illustrative single runs, not service guarantees.

### Checks after round one

All 109 tests and both typechecks passed after 608900e01. With only Git
and standard system programs on PATH, the 13 transport tests and HTTP
exercise also passed. Git lists the controls and omits the ignored files
in both repositories. One grep looks for both bodies and finds only the
committed control. Library open, follow and backlink checks use each
repository's own address and revision.

Credential-bearing URLs now fail before body parsing. The deferred
finding 1-s3gu.3 was also fixed in 608900e01. The reader and endpoint
share one platform check. A malformed request on an unsupported system
gets the same response as a disabled reader.

### Owner and client constraints

`docs/architecture/private-notes.md` gives synthetic setup and checks, the
request/response example, permissions, key storage and rotation, withdrawal,
rollback, machine trust, client disposal, bounds and remaining risks. Setup
uses one external file and one key file per root, with no per-folder settings.
Replacing only the key file leaves a previously supplied key authorized while
its old fingerprint remains granted; the tests document this intentional
metadata-only contract. Rotation removes the grant first.

Only synthetic fixtures and loopback were used. IPv4 and IPv6 were exercised
with real HTTP. Public socket identities, physical bind aliases, wrong owners,
mount changes and unsupported platforms were simulated at their trust
boundaries; no public socket, privileged mount or native macOS run was used.
This host verified Linux x64, not ARM64. No heavy build, deployment, installed
configuration, live grant or registry change was performed. Independent review
and builds are left to the mission lead. Client integration is outside this
item; its types and disposal constraints were sent to the lead.

The implementation rereads and validates the small complete grant three times
per authorized request: before root pinning and in both reader callbacks.
This trades bounded extra filesystem work for a clear revocation boundary.
Filesystem calls cannot be cancelled while stalled in the kernel, a walk has
no atomic snapshot, and a later denial cannot retract delivered bytes.

### Responses

- 1-s3gu.1: fixed in 608900e012aa0f7393bd91f3bb9f54f0da98a722
- 1-s3gu.2: fixed in 608900e012aa0f7393bd91f3bb9f54f0da98a722
