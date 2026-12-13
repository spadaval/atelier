# Evidence for the architecture decision

## 13 December 2026

The first trial landed at 01a941d48 after a separate Gemini reviewer
gave conditional approval. The implementer fixed all three conditions.
The requested GPT-6.1 Sol review at xhigh took place after merge. Sol
verified those fixes and found three more problems in the evidence.
I checked the probes against the runner, loader and CLI. All three
findings hold. The comparison now depends on atelier-8gf9 so that a
successful run proves the refusals and distinguishes preview, execution
and skipped evaluation. The lead will assign subsequent reviews directly.

The delivery trial in atelier-19s9 owns the deferred finding
atelier-u3i8/1-goo8.4. Both engines currently check for the presence
of a reviewed revision without checking for later code edits. Verify
the refusal in both engines before counting stale approval as covered.
