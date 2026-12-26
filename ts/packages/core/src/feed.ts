import type { FileSink } from "bun"

/**
 * Writes `input` to a child process and closes its stdin, which was opened
 * with `stdin: "pipe"`. Run it beside the reads of the child's output, or a
 * long input and a long output wait for each other.
 *
 * Bytes given to `Bun.spawn` as `stdin` would do the same, but Bun keeps them
 * in a descriptor that stays open after the child exits, until garbage
 * collection (seen in 1.4.5 and 1.5.0).
 */
export async function feed(stdin: FileSink, input: string): Promise<void> {
  try {
    await stdin.write(new TextEncoder().encode(input))
    await stdin.end()
  } catch (e) {
    // The child exited without reading it all: its status says whether that is a failure.
    if ((e as NodeJS.ErrnoException).code !== "EPIPE") throw e
  }
}
