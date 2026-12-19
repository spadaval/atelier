---
schema: atelier.item
schema_version: 3
id: atelier-8ic9
title: Resolve one Markdown or mission link at an authorized Git revision
status: approved
mission: atelier-wrx4
labels: []
priority: medium
blocked_by: []
implementers:
- thread:delegated-task:command%3Amcp%3A0c1a14ee-4197-440e-961f-2908651ad747%3Adelegate-task%3Ab1b462dc-1fcf-4d71-b041-faddaba514e0
- mcp:launch:8247f0f2b7ef454bbda89fc973b64348e6044eda865d725d2e3e61cdf97e5be2
ready: null
trivial: null
caused_by: null
created_at: 2026-12-19T17:24:47.408Z
---

## Goal

Open a portable project link from outside a checkout. Give the reader
the source text, project, exact commit and location needed to verify a
decision or mission without knowing the machine's layout.

## Ready for review

- [x] From outside any Git checkout, a CLI example and an automated test open the document with and without its heading, the mission body and a file in a new folder. Compare the returned commit and content with Git. Check the same-folder control separately. Neither Git tree nor the mapping changes on read.
- [x] Return the whole Markdown file and the unique heading line when requested. Test missing and ambiguous headings, front matter and code fences. Refuse mission fragments, invalid or mismatched mission records and a mission found only on another branch, even if checked out.
- [x] Exercise a moved checkout, identical basenames, duplicate bindings for one key, a renamed document and a disconnected source. Verify the checkout root. A missing nested checkout cannot resolve through a parent. A duplicate blocks its key without affecting unrelated keys.
- [x] After success, withdraw the grant. An origin, execution trust or an opted-in Desk summary must still give the same denial as an unknown key. Withhold target metadata, content, paths and raw errors. The link never supplies the mapping.
- [x] Reject malformed or escaping addresses, symlinks, invalid UTF-8, binary content and blobs over 1 MiB. Check size before reading a blob. Working-tree edits and executable project files have no effect.
- [x] Document grammar, local binding, revocation, trust limits and the number of source edits to repair a rename. Report the before and after trial, repair count, focused tests and typecheck.

## Scope

Use the Bun CLI and a reusable resolver in `ts`, with tests, help and
documentation. No daemon, automatic discovery, new writer or change to
the existing meaning of an opted-in summary source.

## Report

`atelier open <address> --sources <file> [--json]` now opens a portable
Markdown or mission destination from outside Git. Core's exported
`resolveProjectLink` implements the same contract for other readers. It
reloads an explicit external JSON binding on every call, fixes its local
branch to one commit, and returns the full source with project, commit,
repository-relative path and optional unique heading line. Mission records
must parse as v3 missions and match their directory at that revision.

The fictional two-repository trial is `bun examples/project-links/run.ts`
from `ts/`; `packages/cli/test/open.test.ts` runs it automatically. Both
repositories have the basename `project`, and every CLI process runs in a
third directory outside Git. Before: `show` rejects both full addresses
even with the right `--repo`. After: document, heading (line 7), complete
mission and new-folder reads match their exact Git commit and content.
The same-folder `Decision.md` control is checked separately using an
ordinary file read. The standalone trial run returned the initial radio
commit `2d8de8117c6524f59877ff72f1964eaf7ef31cbc`; later runs create their own
disposable commits and compare them directly.

A checkout move first returns `source_unavailable`; one local root edit
restores the same source. A duplicate blocks `kite` while `notes` still
opens. Renaming `Power plan.md` to `Cell plan.md` makes the old destination
absent. Repair took one incoming destination edit, zero binding edits;
N incoming links require N edits. The new folder required zero mapping
edits. Disconnecting the selected root never opens the other same-basename
checkout. Grant removal after success returns exactly the unknown-key
denial, with no target metadata or raw errors. Tests retain an origin and
execution trust, and use the Desk's existing summary reader to verify that
an opted-in fictional program summary remains readable before and after
document revocation. No Desk code or grant semantics changed.

The focused tests cover front matter, fences, CRLF, missing and duplicate
headings, proposed missions on the checked-out but unbound branch,
malformed and mismatched mission schemas, nested checkout disappearance,
symlinks, invalid UTF-8, binary controls, the 1 MiB boundary, dirty files,
executable project files and ambient Git overrides. A spawn spy verifies
that an oversized blob is refused without a blob-content read. Mapping
bytes, Git refs, HEAD and working-tree state remain unchanged around reads.
Linked worktrees are accepted as checkout roots. Bindings inside any named
source checkout are refused.

Validation: 47 tests passed across `packages/core/test/project-links.test.ts`,
`packages/cli/test/open.test.ts`, `packages/cli/test/cli.test.ts`,
`packages/cli/test/forms.test.ts` and `packages/cli/test/dogfood.test.ts`.
`bun run typecheck` passed. The standalone CLI trial passed. No heavy build
was run; the full suite and compiled release checks remain for CI.

Help, `ts/README.md`, `docs/product.md` and `docs/design.md` describe the
grammar, independent document grants, revocation, heading subset, bounded
Git reads and repair cost. Remote access, client rendering, long-term
recall and repository replacement continuity remain outside this result.
The operator must update a binding when replacing its repository in place.

### Responses

- 1-qgmm.1: fixed in da39d2e6437295370ea6adb8b6eb14acf260162b
