---
schema: atelier.review
schema_version: 3
round: 2
commit: c74a300b26e9e19cb9f38e978fe2910e8bc4acf7
reviewers:
- thread:delegated-task:command%3Amcp%3Aaf7b7559-51e8-45d0-b4b3-60f2bf494ca4%3Adelegate-task%3A00c8292d-639c-4054-9fce-e47ca3f0aa9c
model: null
verdict: null
created_at: 2026-12-20T01:11:00.477Z
---

## Summary

<!-- What you checked and how, and what you could not check. -->

## Finding 1: Important: Pin the root handle and post-check contract across the core-to-Desk boundary
Recommendation: fix now
Was: 1-uz7u.1
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 2: Important: Specify exact exclusions ("dependencies", dot-paths) and which skips mark coverage incomplete
Recommendation: fix now
Was: 1-uz7u.2
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 3: Important: Settle the proof-file contract (SHA-256 preimage, key uniqueness, and file permission bounds)
Recommendation: fix now
Was: 1-uz7u.3
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 4: Important: Keep Linux-only pinned-handle FFI safe for non-Linux and linux-arm64 releases and non-blocking for Desk
Recommendation: fix now
Was: 1-uz7u.4
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 5: Important: Name how Desk loads grants and prove that the server never reads the workspace key file
Recommendation: fix now
Was: 1-wi6b.1
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 6: Important: Specify the shared search/open contract, including Origin/Host checks the Library must not supply
Recommendation: fix now
Was: 1-wi6b.2
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 7: Important: The isolation trials can pass without two titled workspaces or a blind shared Library
Recommendation: fix now
Was: 1-wi6b.3
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->

## Finding 8: Important: Pin which paths are skipped or rejected and the remaining numeric bounds
Recommendation: fix now
Was: 1-wi6b.4
Response: fixed in 9460d7dcf1e4c9077d3bb26c7aec347f624beabc
Now: kept
<!-- Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why. -->
