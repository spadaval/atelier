// The token that opens the follow-up card routes (cards-api.ts) and nothing
// else. T3 Code's frontend and `atelier card` read it from its file, which
// the server makes at its first start (docs/architecture/server.md, "The
// token file"). Only its digest is kept, and no message here quotes the file.
import crypto from "node:crypto"
import { closeSync, constants, fstatSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

const digest = (text: string) => crypto.createHash("sha256").update(text).digest()

/**
 * The digest of the token in `file`, which is made when there is none and
 * never replaced. It throws, saying why, where the file is not one that only
 * its owner can read and write, holding 64 hex digits and nothing else.
 */
export function loadCardsToken(file: string): Buffer {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  try {
    writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600, flag: "wx" })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e
  }
  // O_NONBLOCK, or a named pipe in its place would hold the server up.
  const fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const found = fstatSync(fd)
    const remedy = "delete it, and the next start makes a new one"
    if (!found.isFile()) throw new Error(`the token file ${file} is not a regular file: ${remedy}`)
    if (found.mode & 0o066) throw new Error(`others can read or write the token file ${file}, so its token may be known: ${remedy}`)
    const token = found.size === 64 ? readFileSync(fd, "utf8") : ""
    if (!/^[0-9a-f]{64}$/i.test(token)) throw new Error(`the token file ${file} does not hold 64 hex digits and nothing else: ${remedy}`)
    return digest(token)
  } finally {
    closeSync(fd)
  }
}

/** Whether an Authorization header holds the token, in a time that says nothing of how much of it was right. */
export function opensCards(header: string | null, token: Buffer): boolean {
  return header !== null && header.startsWith("Bearer ") && crypto.timingSafeEqual(digest(header.slice(7)), token)
}
