import type { FileSink } from "bun"

/** A child process, of which `stdin` is there where it was opened with `stdin: "pipe"`. */
export interface Fed {
  readonly stdin?: Pick<FileSink, "write" | "end"> | number | null | undefined
  kill(): void
}

/**
 * Writes `input` to a child process and closes its stdin; with no input or no
 * pipe it does nothing. Run it beside the reads of the child's output, or a
 * long input and a long output wait for each other.
 *
 * Where the input cannot be written, the child is killed before its stdin is
 * closed, and this throws why. It must not see the end of an input that was
 * cut short: `git update-ref --stdin` would move the refs it had read so far.
 * A child that exits without reading it all is no failure here: its status
 * says whether it is one.
 *
 * Bytes given to `Bun.spawn` as `stdin` would do the same, but Bun keeps them
 * in a descriptor that stays open after the child exits, until garbage
 * collection (seen in 1.4.5 and 1.5.0).
 */
export async function feed(child: Fed, input: string | undefined): Promise<void> {
  const { stdin } = child
  if (input === undefined || !stdin || typeof stdin === "number") return
  const failures: unknown[] = []
  for (const step of [() => stdin.write(new TextEncoder().encode(input)), () => stdin.end()]) {
    try {
      await step()
    } catch (e) {
      if ((e as { code?: unknown } | null | undefined)?.code === "EPIPE") continue
      failures.push(e)
      child.kill()
    }
  }
  if (failures.length) throw failures[0]
}
