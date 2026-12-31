// What a text that leaves this host must not carry: a thread's address, a
// tailnet's names and addresses, and a path on a host. `scrub` replaces each
// match with what it was, and keeps the rest of the text.
//
// It removes at least what ts/packages/cli/test/private-details.ts finds,
// which this repository's tracked files are held to. It takes more: a home
// directory whose user name is one of that file's placeholders is a real path
// on somebody's host.

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
/**
 * A thread as a record names it: `thread:<id>`, also percent-encoded,
 * `mcp:launch:<id>`, or the bare session ID an older record holds, a
 * subagent's after its parent's.
 */
const THREAD = new RegExp(String.raw`\b(?:thread|delegated-task|mcp(?::|%3A)launch)(?::|%3A)[^\s"'\`<>()[\]{},;]+|(?:\bmcp(?::|%3A))?${UUID}(?:/${UUID})?`, "gi")

/** A tailnet's DNS name, whole, with a user name in front of it. */
const TAILNET_NAME = /(?<![\w.-])[\w.-]*[a-z0-9-]\.ts\.net\b/gi
/** Shared address space (RFC 6598), which a tailnet assigns from, and Tailscale's own IPv6 prefix. */
const TAILNET_V4 = /(?<![\d.])100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}(?!\.?\d)/g
const TAILNET_V6 = /\bfd7a:115c:a1e0:[0-9a-f:.]*(?:%\w+)?/gi
const USER_AT = /(?<![^\s@/])[^\s@/]+@(?=\[(?:host|address)\])/g

/**
 * Where a path on a host starts. An absolute path is told from a route, such
 * as `/api/history`, by its first directory, so only those that hold people's
 * files are here. An escape such as `\n` may come before one.
 */
const START = [
  String.raw`\bfile:(?=[\\/~.]|[a-z]:)`,
  String.raw`(?:(?<=\\[nrt])|(?<![\w.~}-]))/(?:home|Users|root|tmp|var|mnt|media|srv|opt|Volumes|private)/(?=[\w.\[])`,
  String.raw`(?<![\w~])~(?:[a-z_][\w.-]*)?[\\/]`,
  String.raw`\$(?:HOME\b|\{HOME\})[\\/]`,
  String.raw`\b[a-z]:[\\/]`,
  String.raw`(?<!\\)\\{2,}[^\s\\]+\\`,
  String.raw`(?<![\w:/\\.])//[\w.[\]-]+/(?=[\w.\[])`,
].join("|")
/**
 * A path to its closing quote where it is quoted; else to the next space,
 * and on through words that go on with a separator, as a directory with a
 * space in its name does.
 */
const PATH = new RegExp(String.raw`(?<=(["'\`]))(?:${START})(?:(?!\1).)*(?=\1)|(?:${START})\S*(?: [^\s\\/:]+[\\/]\S*)*`, "gi")
/** Punctuation that ends the sentence or the bracket around a path, not the path. */
const CLOSING = /[.,;:!?)\]}"'`>]*$/

export function scrub(text: string): string {
  return (
    text
      .replace(THREAD, "[thread]")
      // Before the paths: what is left of a URL whose host is gone may be one.
      .replace(TAILNET_NAME, "[host]")
      .replace(TAILNET_V4, "[address]")
      .replace(TAILNET_V6, "[address]")
      .replace(USER_AT, "")
      .replace(PATH, (path) => "[path]" + CLOSING.exec(path)![0])
  )
}
