import { resolveProjectLink } from "@atelier/core"

export const OPEN_HELP = `atelier open <ADDRESS> --sources <FILE> [--json]

Read one authorized local Git revision, from any working directory.
  atelier://<key>/<encoded/path.md>[#heading-slug]
  atelier://<key>/@mission/<mission-id>

FILE is a reader-owned JSON file outside the source checkout:
  {"version":1,"sources":[{"key":"kite","root":"/canonical/checkout",
    "branch":"master","read":true}]}

The branch must be local and the root must be the canonical checkout root.
No file is discovered automatically. Remove the entry or set read:false to
revoke access. Each read checks again. A link, origin, execution trust and
Desk summary access grant no document access.

Return the whole UTF-8 Markdown file (at most 1 MiB), its exact commit and
repository-relative path, plus a one-based heading line when requested.
Headings are ATX (# through ######), outside front matter and code fences.
Slugs lowercase letters, remove punctuation, and replace whitespace with
hyphens. Duplicate slugs fail. Mission fragments fail. Paths percent-encode
UTF-8 per segment; dot segments, separators inside segments and queries fail.
No fetch, project execution, working-tree fallback or writes.

See ts/README.md, "Portable project links", for a reproducible trial.`

export async function openProjectLink(address: string, sources: string | undefined, json: boolean) {
  const result = await resolveProjectLink(address, sources)
  const out = json ? JSON.stringify(result, null, 2) : result.ok
    ? `${result.project} at ${result.commit}\n${result.path}${result.line === undefined ? "" : `:${result.line}`}\n\n${result.text}`
    : result.message
  return { out, code: result.ok ? 0 : 1 }
}
