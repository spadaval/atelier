// What `scrub` takes out of a text and what it leaves. The private examples
// are put together from parts, since this repository's tracked files may not
// hold one (packages/cli/test/public-files.test.ts).
import { expect, test } from "bun:test"
import { kinds } from "../../cli/test/private-details.ts"
import { SNAPSHOT_TEXT, githubPage, outwardText, scrub } from "../src/index.ts"

const path = (...parts: string[]) => ["", ...parts].join("/")
const windows = (...parts: string[]) => ["C:", ...parts].join("\\")
const HOME = path("home", "carol", "notes")
const HOST = ["box", "tail0", "ts", "net"].join(".")
const V4 = [100, 64, 0, 1].join(".")
const V6 = ["fd7a", "115c", "a1e0", "", "1"].join(":")
const UUID = "0a1b2c3d-0000-4000-8000-00000000000f"

const REMOVED: readonly (readonly [string, string])[] = [
  // Home directories, whoever's.
  [`Move ${HOME}/a.md, then stop`, "Move [path], then stop"],
  [`(see ${HOME}).`, "(see [path])."],
  [`${path("Users", "carol")} and ${path("home", "user", "x")}`, "[path] and [path]"],
  [`"first\\n${HOME}"`, `"first\\n[path]"`],
  [`PATH=${HOME}:${HOME}`, "PATH=[path]"],
  [`Read "${path("home", "carol", "My Notes", "a b.md")}" again`, `Read "[path]" again`],
  // A directory's name may start with any character.
  ...["élan", "-carol", "\u{1f600}", "(carol)", "/carol"].map((name) => [`Read ${path("home", name, "private.md")} now`, "Read [path] now"] as const),
  // Typographic quotes are quotes.
  ...["“”", "‘’", "„“", "«»"].map(([open, close]) => [`Read ${open}${path("home", "carol", "My Old Notes", "a b.md")}${close} again`, `Read ${open}[path]${close} again`] as const),
  // Other paths on a host.
  ["Clean ~/projects/x up", "Clean [path] up"],
  ["Clean ~carol/x and $HOME/y up", "Clean [path] and [path] up"],
  ["Clean ~élan/x, ~_carol/x and ~жук/x up", "Clean [path], [path] and [path] up"],
  [`Open file://${HOME} now`, "Open [path] now"],
  ["Stop writing /tmp/carol/x, /var/home/carol and /mnt/c/Users/carol", "Stop writing [path], [path] and [path]"],
  [`Read ${windows("Users", "carol", "x")} once`, "Read [path] once"],
  [`Read "${windows("Users", "Carol Smith", "x")}" once`, `Read "[path]" once`],
  ["Read d:/work/x once", "Read [path] once"],
  ["Mount \\\\nas\\share\\x here", "Mount [path] here"],
  ["Mount //nas/share here", "Mount [path] here"],
  ["Mount //nas/élan here", "Mount [path] here"],
  // A tailnet.
  [`Serve http://${HOST}:3780/api/history`, "Serve http://[host]:3780/api/history"],
  [`Ask carol@${HOST} or ${HOST.toUpperCase()}`, "Ask [host] or [host]"],
  [`http://${HOST}${HOME}`, "http://[host][path]"],
  [`Bind ${V4}:3780 and [${V6}]:3780`, "Bind [address]:3780 and [[address]]:3780"],
  [`Try a.${V4} and ${V4}${V4}`, "Try a.[address] and [address]"],
  // The zone of an address, whole, and the user in front of one in brackets.
  [`Bind [${V6}%carol-private]:22 or ${V6}%25carol.private, then`, "Bind [[address]]:22 or [address], then"],
  [`Clone ssh://carol@[${V6}]:22/repo or ssh://carol@[${V6}%eth0]/repo`, "Clone ssh://[[address]]:22/repo or ssh://[[address]]/repo"],
  [`Clone ssh://carol@${V4}/repo or carol@example.com@${HOST}:repo`, "Clone ssh://[address]/repo or [host]:repo"],
  // Threads.
  [`Tell thread:delegated-task:command%3Amcp%3A${UUID}%3Adelegate-task%3A${UUID}, please`, "Tell [thread], please"],
  [`Tell mcp:launch:0123456789abcdef, mcp:${UUID} or ${UUID}/${UUID}`, "Tell [thread], [thread] or [thread]"],
]

test("each private form is replaced, and the rest of the text is kept", () => {
  for (const [from, to] of REMOVED) expect([from, scrub(from)]).toEqual([from, to])
})

test("what it leaves passes the check on tracked files, and a second scrub finds nothing", () => {
  const pieces = REMOVED.map(([from]) => from)
  const joined = (by: string) => pieces.flatMap((a) => pieces.map((b) => a + by + b))
  const every = ["", ".", " ", "/", ":", "\\", "\"", "(", ","]
  const wrong = every.flatMap(joined).filter((x) => kinds(scrub(x)).length > 0 || scrub(scrub(x)) !== scrub(x))
  // Straight after a word or a dot, `/home/` is inside a longer path, as that check has it.
  wrong.push(...every.slice(2).flatMap(joined).filter((x) => /carol|tail0|0a1b2c3d/i.test(scrub(x))))
  expect(wrong).toEqual([])
})

test("a form written straight after another is replaced too, and a second scrub finds nothing", () => {
  const forms = [
    HOST, V4, V6, `${V6}%carol-private`, UUID, `thread:carol`, `delegated-task:carol`, `mcp:launch:carol`, `mcp:${UUID}`,
    `${HOME}/a.md`, path("tmp", "carol"), "~/carol", "~carol/x", "$HOME/carol", "file:///carol", windows("carol", "x"), "\\\\nas\\carol", "//nas/carol",
  ]
  const left = /carol|private|tail0|0a1b2c3d|a1e0|100\.64|nas/i
  const wrong: [string, string][] = []
  for (const a of forms)
    for (const b of forms)
      for (const c of ["", ...forms]) {
        const out = scrub(a + b + c)
        if (left.test(out) || scrub(out) !== out) wrong.push([a + b + c, out])
      }
  expect(wrong.slice(0, 10)).toEqual([])
})

test("an unquoted path ends at the first space, and what follows is kept", () => {
  for (const rest of ["docs/design.md", "and/or docs/design.md", "Old Notes/x.md now"]) expect(scrub(`Read ${HOME} ${rest}`)).toBe(`Read [path] ${rest}`)
})

test("ordinary text is left whole", () => {
  for (const text of [
    "Serve /api/history and /api/repos/<slug>/items from one read",
    "Show the mission in the thread: a one-file page",
    "Leave nothing behind in /tmp",
    `Say "/home/", (/tmp/), “/home/” and /home/…`,
    "Take ~3/4 of the time, or ~0.5/1",
    "Serve ~10ms/request in ~3 days, ~-3/4 of it cached",
    "Read ts/packages/core/src/x.ts:12 and/or docs/design.md",
    "Refuse https://example.com/home and http://127.0.0.1:3780/",
    `Skip ${[100, 63, 0, 1].join(".")}, version 1.100.64.0.1 and a.ts.network`,
    "Say what the file: line form means, at 50~60%, with \\n and a ratio of 3:/4",
    "Rename atelier-desk → atelier-server",
  ])
    expect(outwardText(text)).toBe(text)
})

test("a text leaves on one line, well formed and with a bound on its length, and a cut makes no new match", () => {
  expect(outwardText(" a\n\tb\u0000c \ud800 ")).toBe("a b c \ufffd")
  const long = outwardText("é".repeat(SNAPSHOT_TEXT + 1))
  expect(long).toBe("é".repeat(SNAPSHOT_TEXT) + "…")
  // Five numbers are a version; its first four, cut off, would be an address.
  const version = "x".repeat(SNAPSHOT_TEXT - V4.length - 1) + " " + V4 + ".5"
  expect(scrub(version)).toBe(version)
  expect(kinds(outwardText(version))).toEqual([])
})

test("a long text takes no more than a moment", () => {
  const started = performance.now()
  for (const piece of ["a.", "/", "\\", "~/", "'~/", "a@", "a:/ ", "thread", "100.", "file:/", "-", "-~", "“~/", "«~/", "~/.", `${V6}%`, `${V4}`, `${HOST}${V4}`, `a@${HOST}`, `${UUID}thread:`]) scrub(piece.repeat(100_000))
  expect(performance.now() - started).toBeLessThan(10_000)
})

test("a page is given only for a repository on github.com, built from its owner and name", () => {
  const page = "https://github.com/acme/tool"
  const token = "s3cret"
  for (const url of [page, `${page}.git`, `${page}/`, `https://carol:${token}@github.com/acme/tool.git`, `https://${token}@github.com/acme/tool`, "git@github.com:acme/tool.git", "ssh://git@github.com:22/acme/tool.git", "ssh://git@ssh.github.com:443/acme/tool.git", "https://GitHub.com/acme/tool"])
    expect([url, githubPage(url)]).toEqual([url, page])
  for (const url of [
    "",
    HOME,
    `file://${HOME}`,
    "../tool",
    "github.com/acme/tool",
    windows("work", "tool"),
    `git@${HOST}:acme/tool.git`,
    `https://${HOST}/acme/tool`,
    `ssh://carol@${V4}/acme/tool`,
    "git@work-alias:acme/tool.git",
    "https://git.example.com/acme/tool",
    "https://github.com.example.com/acme/tool",
    "https://github.com/acme",
    `https://github.com/acme/tool?token=${token}`,
    `https://github.com/acme/${"x".repeat(300)}`,
    "https://github.com/acme/..",
  ])
    expect([url, githubPage(url)]).toEqual([url, undefined])
})
