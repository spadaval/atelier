// The scrub of every string that leaves this host in a snapshot. It replaces
// each match of the forms below with what it was, and keeps the rest:
// - a path in a home directory, under the other roots in ROOTS, or written
//   with `~`, `$HOME`, `file:`, a drive letter or a server's name in front;
// - a tailnet's DNS names and addresses, with the user in front of one;
// - a thread's address, and a bare session ID.
//
// It promises those forms and nothing else. A text is free, so no pattern can
// tell every private part of it from ordinary words: ts/README.md, "The
// snapshot", names what is not caught. Within the forms, it removes at least
// what ts/packages/cli/test/private-details.ts finds, which this repository's
// tracked files are held to, and also the home directories of that file's
// placeholder names, which are real paths on somebody's host.

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
/**
 * A thread as a record names it: `thread:<id>`, also percent-encoded,
 * `mcp:launch:<id>`, or the bare session ID an older record holds, a
 * subagent's after its parent's. One may follow a word directly.
 */
const THREAD = new RegExp(String.raw`(?:thread|delegated-task|mcp(?::|%3A)launch)(?::|%3A)[^\s"'\`<>()[\]{},;]+|(?:mcp(?::|%3A))?${UUID}(?:/${UUID})?`, "gi")

/** What may follow a tailnet's name or address directly and is no part of it, though it starts with a letter. */
const NEXT = String.raw`file:|[a-z]:[\\/]`
/** A tailnet's DNS name, whole. */
const TAILNET_NAME = new RegExp(String.raw`(?<![\w.-])[\w.-]*[a-z0-9-]\.ts\.net(?:\b|(?=${NEXT}))`, "gi")
/** Shared address space (RFC 6598), which a tailnet assigns from: one address or several run together, but not part of a longer run of numbers, such as a version. */
const TAILNET_V4 = /(?<!\d|\d\.)(?:100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})+(?!\.?\d)/g
/** Tailscale's own IPv6 prefix, with the zone after `%`, any name, to the next space, bracket or quote: a path straight after it goes with it. */
const TAILNET_V6 = new RegExp(String.raw`fd7a:115c:a1e0(?=:)(?:(?!${NEXT})[0-9a-f:.])*(%[^\s[\]"'\`“”„‘’‚«»]*)?`, "gi")
/** The user in front of a tailnet's name or address, once that is replaced. An IPv6 one has brackets of its own in a URL. */
const USER_AT = /(?<![^\s/])[^\s/]*@(?=\[?\[(?:host|address)\])/g

/** Punctuation that ends the sentence or the bracket around a match, not the match. `\x60` is a backtick, which PATH's `u` flag lets nobody escape. */
const CLOSERS = String.raw`.,;:!?…)\]}"'\x60>“”‘’»`
const CLOSING = new RegExp(`(?<![${CLOSERS}])[${CLOSERS}]*$`)
const closing = (match: string) => CLOSING.exec(match)![0]

/**
 * Where a path on a host starts. An absolute path is told from a route, such
 * as `/api/history`, by its first directory, so only those that hold people's
 * files are here. An escape such as `\n` may come before one. A directory's
 * name may start with any character, but closing punctuation alone is none.
 */
const ROOTS = "home|Users|root|tmp|var|mnt|media|srv|opt|Volumes|private"
const NAME = String.raw`(?=[^\s/])(?![${CLOSERS}]+(?:\s|$))`
const START = [
  String.raw`\bfile:(?=[\\/~.]|[a-z]:)`,
  String.raw`(?:(?<=\\[nrt])|(?<![\w.~}-]))/(?:${ROOTS})/+${NAME}`,
  // A user's name starts with a letter of any script or `_`: `~10ms/request` and `~-3/4` are amounts. The longest name has 255 bytes.
  String.raw`(?<![\w~])~(?:[\p{L}_][^\s\\/]{0,254})?[\\/]`,
  String.raw`\$(?:HOME\b|\{HOME\})[\\/]`,
  String.raw`\b[a-z]:[\\/]`,
  String.raw`(?<!\\)\\{2,}[^\s\\]+\\`,
  String.raw`(?<![\w:/\\.])//[\w.[\]-]+/${NAME}`,
].join("|")
/** A path to its closing quote where a quote opens it, typographic ones too; else to the next space. */
const PATH = new RegExp(
  [
    String.raw`(?<=(["'\x60]))(?:${START})(?:(?!\1).)*(?=\1)`,
    String.raw`(?<=[“”„])(?:${START})[^“”„]*(?=[“”])`,
    String.raw`(?<=[‘’‚])(?:${START})[^‘’‚]*(?=[‘’])`,
    String.raw`(?<=[«»])(?:${START})[^«»]*(?=[«»])`,
    String.raw`(?:${START})\S*`,
  ].join("|"),
  "giu",
)

export function scrub(text: string): string {
  // What stands in for one match can end the word that hid another, so go
  // on until nothing changes. No proof here says that this always comes: the
  // tests run it on hostile and on long inputs, and it ends on each.
  for (;;) {
    const next = once(text)
    if (next === text) return text
    text = next
  }
}

function once(text: string): string {
  return (
    text
      .replace(THREAD, "[thread]")
      // Before the paths: what is left of a URL whose host is gone may be one.
      .replace(TAILNET_NAME, "[host]")
      .replace(TAILNET_V4, "[address]")
      .replace(TAILNET_V6, (_, zone?: string) => "[address]" + (zone ? closing(zone) : ""))
      .replace(USER_AT, "")
      .replace(PATH, (path) => "[path]" + closing(path))
  )
}
