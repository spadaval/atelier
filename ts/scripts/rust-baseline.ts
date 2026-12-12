#!/usr/bin/env bun
// Stands in for the Rust `atelier` that parity tests compare with, now that
// this repository no longer builds it (atelier-zsqd).
//
// Recording: with RUST_ATELIER naming a Rust `atelier` binary and
// RUST_ATELIER_LOG a file, it runs that binary with its own arguments, input
// and environment, passes its output and exit status through unchanged, and
// appends one JSON line per call to the log: the arguments, the thread
// (T3CODE_THREAD_ID), the output and the exit status.
//
// Replaying: without RUST_ATELIER, it answers from a record
// (RUST_ATELIER_RECORD, or ../parity/fixture-baseline.json beside this
// script), keyed by the arguments and the thread. A call the record does not
// hold exits 70 and says so, since its answer can no longer be made. See
// ts/parity/README.md.
import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"

interface Answer {
  readonly args: readonly string[]
  readonly thread: string | null
  readonly stdout: string
  readonly stderr: string
  readonly code: number
}

const key = (args: readonly string[], thread: string | null) => JSON.stringify([args, thread])

const args = process.argv.slice(2)
const thread = process.env.T3CODE_THREAD_ID ?? null
const real = process.env.RUST_ATELIER

if (real) {
  const p = Bun.spawnSync([real, ...args], { stdin: "inherit", stdout: "pipe", stderr: "pipe", env: process.env })
  const answer: Answer = { args, thread, stdout: p.stdout.toString(), stderr: p.stderr.toString(), code: p.exitCode ?? 1 }
  if (process.env.RUST_ATELIER_LOG) appendFileSync(process.env.RUST_ATELIER_LOG, JSON.stringify({ cwd: process.cwd(), ...answer }) + "\n")
  process.stdout.write(p.stdout)
  process.stderr.write(p.stderr)
  process.exit(answer.code)
} else {
  const file = process.env.RUST_ATELIER_RECORD ?? join(import.meta.dir, "../parity/fixture-baseline.json")
  const record = JSON.parse(readFileSync(file, "utf8")) as { readonly answers: readonly Answer[] }
  const found = record.answers.find((a) => key(a.args, a.thread) === key(args, thread))
  if (!found) {
    process.stderr.write(`rust-baseline: ${file} holds no answer for \`atelier ${args.join(" ")}\` as thread ${thread ?? "(none)"}; the Rust tool that made the record is gone, so re-record it from a commit that still builds it (ts/parity/README.md).\n`)
    process.exit(70)
  }
  process.stdout.write(found.stdout)
  process.stderr.write(found.stderr)
  process.exit(found.code)
}
