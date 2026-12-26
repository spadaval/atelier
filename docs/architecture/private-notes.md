# Search saved private notes with a local proof

`POST /api/private-notes` searches the saved Markdown of one approved Linux
checkout, including ignored and untracked drafts. It never registers that
checkout in Desk or Library. Without `private_notes_file`, it grants nothing.
The [client types](../../ts/packages/server/src/api/PrivateNotes.ts) and
[approved contract](../../.atelier/missions/atelier-23pi/decisions.md) define
the interface. There is no UI or client integration in this change.

## Rehearse without private files

From `ts/`, run these commands sequentially:

```sh
bun examples/private-notes/desk.ts
bun test packages/server/test/private-notes.test.ts
bun examples/private-notes/run.ts
```

The HTTP exercise creates two temporary Git repositories with the same
checkout name and note title, separate deterministic fake keys, ignored
drafts and committed controls. Its owner file is outside both checkouts.
It reads each fake key explicitly, searches and opens each draft, refuses
crossed keys and hits, discovers a new folder, withdraws the grant and
checks that shared access still works. Both roots pass the Library checks.
`git ls-files` and `git grep` include the controls and skip the ignored
drafts with the standard exclusions. Only the committed controls are shared.
Snapshots check the Git index, refs, modes and saved bytes. The exercise
prints aggregate timing and coverage, then removes its temporary files.
The core exercise also measures a 1,200-file corpus and partial scans.
No installed configuration, user file or external service is used.

The tests use real IPv4 and IPv6 loopback listeners. Untrusted listener
identities are injected at the handler boundary, so tests never bind a
public socket. Deterministic metadata hooks exercise withdrawal during a
failed open and while another operation holds the reader. Mount boundary
and non-Linux checks are simulated in the core suite; privileged mount
operations and a native macOS run are not part of the local exercise.

## Owner setup

Enable this only when the workspace, its OS user, its file service and the
Desk are trusted on the same Linux machine. A repository cannot grant
itself access. The operator must control the Desk configuration and the
external grant file, including their parent directories. Do not place
either in a workspace, a synced directory or a shared cache. A trusted
parent may be 0775; its writers must be trusted. Use a local filesystem
whose kernel calls are expected to finish promptly.

1. Pick the exact canonical absolute checkout root. No symlink component,
   trailing slash, `.` or `..` is accepted. Use a normal checkout with a
   real `.git` directory on the root's mount. Linked worktrees are refused.
   Confirm that the whole visible Markdown tree is appropriate for this
   workspace's readers, including future folders and untracked drafts.
2. Generate an independent random 32-byte key using the OS random source.
   Encode it as 64 lowercase hexadecimal digits, with at most one final
   LF, in `.git/atelier-private-reader`. Create it with mode 0600, owned by
   the effective user running Desk. It must be an ordinary single-link
   file on the root's mount. Never put its bytes in a document, environment
   variable, command argument, URL, log or Git record. The deterministic
   keys in the exercise are fixtures and must never be reused for access.
3. Hash the 32 decoded bytes with SHA-256. In an external owner file write
   exactly this schema, replacing the fictional values:

   ```json
   {"version":1,"grants":[{"root":"/srv/fiction","sha256":"<64 lowercase hex digits>"}]}
   ```

   Create the file as 0600 or 0400, owned by Desk's effective user, with one
   link and no symlink ancestors. There may be 0 to 64 grants in at most
   32 KiB. Roots and fingerprints must be unique. Roots cannot overlap,
   including through aliases; any invalid entry disables the complete
   file. Keep it outside every workspace tree. Desk checks that it is
   outside all roots named in the file and refuses noncanonical roots.
4. Add the absolute owner file path to the operator's Desk TOML:

   ```toml
   caller = "fictional-reader"
   private_notes_file = "/srv/fiction-reader/grants.json"
   listen = ["127.0.0.1:3780"]
   hosts = ["127.0.0.1", "localhost"]
   fetch_seconds = 0
   ```

   A private-only configuration is valid. `repos`, `roots`, `program_repos`,
   `library_sources`, `read_origins` and `library_origins` grant no private
   access. Keep private checkouts out of public discovery settings. Restart
   through the owner's normal service procedure to load the new setting;
   grant contents themselves are reread on every request.
5. Through the trusted workspace file service, explicitly read only this
   workspace's key for a requested private operation. Validate the exact
   hex format and strip at most one final LF. Send it with that same
   canonical workspace root through an authenticated trusted tunnel to
   Desk's loopback listener. A general port forward to an untrusted Desk
   can steal the proof. Never ask a browser renderer to send this request.

The repeatable fixture implements steps 1 through 5 with fake data in
[`fixture.ts`](../../ts/examples/private-notes/fixture.ts) and
[`desk.ts`](../../ts/examples/private-notes/desk.ts). It uses one owner
file, two key files and no per-folder registration.

## Consumer requests

Use `application/json` with strict UTF-8 JSON, at most 8 KiB. Fields are
exact, and duplicate JSON keys are refused. A key in these examples is
abbreviated; a request needs all 64 digits. Root and path are each at most
1,024 UTF-8 bytes. Query is a nonblank single-line literal, at most 256
UTF-8 bytes. Matches use Unicode lowercase with no normalization.

```json
{"op":"search","root":"/srv/fiction","key":"<fake proof>","query":"blue boat"}
```

The 200 response has exactly this shape (digest abbreviated):

```json
{"hits":[{"path":"Ideas/Boat.md","title":"Blue boat","excerpt":"# Blue boat","line":1,"digest":"<SHA-256>"}],"files":1,"bytes":12,"incomplete":false}
```

Open with the returned path and digest:

```json
{"op":"open","root":"/srv/fiction","key":"<fake proof>","path":"Ideas/Boat.md","digest":"<SHA-256>"}
```

```json
{"path":"Ideas/Boat.md","text":"# Blue boat\n","digest":"<SHA-256>"}
```

Lines are one-based. The digest covers exact saved UTF-8 bytes, including
BOM and line endings. A rename, changed bytes, missing file or ineligible
selection yields 409 `{"error":"stale"}`. Search again. Invalid query or
path yields 400 `{"error":"invalid"}` only after authorization. A proved
contender yields 503 `{"error":"busy"}` with no queue. Missing proof,
unknown root, disabled configuration, invalid grant, unsupported platform,
withdrawal and transport trust failures all yield 404
`{"error":"unavailable"}`. Malformed framing may yield 400 `invalid`.
Errors never include the query, path, key, grant or root.

The route accepts only POST on an actual loopback listener with an approved
loopback Host matching the request URL. Every Origin, including a trusted
Library origin or same-origin browser, is refused, as are forwarded headers,
URL selectors, redirects and preflights. Every response is `no-store` with
no CORS. There is no list of roots. Other Desk and Library routes keep
their existing independent behavior.

## Withdrawal and rollback

Remove the grant entry or its file first. A new request must return 404
`unavailable`; any in-flight search, open or refusal also loses authority
at its final check. Deleting `.git/atelier-private-reader` also revokes.
The Desk pins the grant, root and ancestors, checks key metadata without
reading key bytes, and rechecks the full grant and the same root before
releasing data. In-flight identity, mode, owner, link count, size or time
changes deny access. All handles and the one-operation slot release on
every exit.

To rotate, withdraw the grant first, create a new random key file with
0600, then install its new fingerprint in the external file. Verify that
the old proof fails and the new one succeeds. **Replacing only the key file
does not revoke an old supplied key while its fingerprint remains granted.**
This follows from Desk deliberately inspecting metadata without reading
the key. Replacing the grant during a request refuses that request even
if the new file has identical contents; later requests may use the new
file after a fresh check.

To roll back completely, withdraw the grant, remove `private_notes_file`
from the Desk configuration, restart by the normal owner procedure, then
remove the workspace key files. Verify the private route gives 404 while
the committed control still opens through shared Library. The synthetic
exercise checks withdrawal before cleaning up automatically. No change to
Git history or working notes is needed.

## Bounds and remaining risks

Search walks visible `.md` files depth first, sorting UTF-8 filename bytes.
It skips hidden names, `node_modules`, `vendor` and nested repositories.
Symlinks, hardlinks, special files, changing identities and mount escapes
are refused. Work is capped at depth 20, 12,000 directory entries, 5,000
attempted files, 1 MiB per file, 16 MiB read, five seconds and 50 hits.
Titles and excerpts are capped at 160 and 320 Unicode scalars; encoded
search and open responses at 256 KiB and 7 MiB. Reads use bounded chunks
and yield to other Desk requests. Partial or uncertain coverage sets
`incomplete`; `files` counts successful searches and `bytes` counts bytes
consumed. Partial results do not prove absence. Policy exclusions alone
do not mark coverage incomplete. Full details are in the approved contract.

This grants the whole eligible tree, not individual notes. There is no
atomic tree snapshot or view into an unsaved editor buffer. A time budget
cannot interrupt a kernel call stalled on storage. OS-level access by the
owner, a compromised trusted client and copies of already returned bytes
are outside this boundary. Clients must clear results and proofs when
hidden, revoked, disconnected or switched to another workspace. Do not
persist them, forward them into shared agent context, or reuse the Desk
app's shared response cache. A later denial cannot retract delivered bytes.
