// A `gh` executable over `FakeGitHub`, for running the compiled CLI against
// a controlled forge: each call loads the forge's state from the JSON file
// `FAKE_GH_STATE` names, answers as `FakeGitHub.transport` does, and saves the
// state back. The forge's repository is the local bare repository the state
// names; nothing reaches a network. A test edits the state file to act as
// CI (`runs`), as the forge's protection (`holdup`, `queued`), or to make a
// merge hang after it lands (`hangAfterMerge`), as a forge that never answers.
import { readFileSync, writeFileSync } from "node:fs"
import { FakeGitHub, type FakePull, type Holdup } from "../../delivery/test/fake-forge.ts"

export interface FakeState {
  bare: string
  pulls: FakePull[]
  runs: FakeGitHub["runs"]
  calls: string[][]
  holdup: Holdup | null
  queued: boolean
  signedOut: boolean
  hangAfterMerge: boolean
  /** The process of a call left hanging after its merge, for the test to end. */
  hungPid?: number
}

export function loadState(path: string): FakeState {
  return JSON.parse(readFileSync(path, "utf8")) as FakeState
}

export function saveState(path: string, s: FakeState) {
  writeFileSync(path, JSON.stringify(s, null, 1))
}

/** A forge with `s`'s state. */
export function restore(s: FakeState): FakeGitHub {
  const gh = new FakeGitHub(s.bare)
  gh.pulls.push(...s.pulls)
  gh.runs.push(...s.runs)
  gh.holdup = s.holdup
  gh.queued = s.queued
  gh.signedOut = s.signedOut
  ;(gh as unknown as { nextRun: number }).nextRun = 1000 + s.runs.length
  return gh
}

if (import.meta.main) {
  const path = process.env.FAKE_GH_STATE
  if (!path) {
    process.stderr.write("fake gh: FAKE_GH_STATE is not set\n")
    process.exit(2)
  }
  const s = loadState(path)
  const gh = restore(s)
  const argv = process.argv.slice(2)
  let hang = false
  gh.afterMerge = () => {
    hang = s.hangAfterMerge
  }
  const r = await gh.transport(argv, { cwd: process.cwd(), timeoutMs: 15_000 })
  saveState(path, { ...s, pulls: gh.pulls, runs: gh.runs, calls: [...s.calls, argv], ...(hang ? { hungPid: process.pid } : {}) })
  // A pending promise alone does not keep the process alive in Bun 1.5: the timer does, until the test kills it.
  if (hang) await new Promise(() => setInterval(() => {}, 60_000))
  process.stdout.write(r.stdout)
  process.stderr.write(r.stderr)
  process.exit(r.code)
}
