// Linux-only, read-only descriptor primitives. No native imports or pathname
// reads of file content: Bun may resolve /proc/self/fd paths before reading.
import * as fs from "node:fs"

export interface PrivateFileMetadata {
  readonly dev: bigint
  readonly ino: bigint
  readonly mount: string
  readonly mode: bigint
  readonly uid: bigint
  readonly nlink: bigint
  readonly size: bigint
  readonly ctimeNs: bigint
  readonly mtimeNs: bigint
}
export const privateNotesSupported = () =>
  process.platform === "linux" && !!fs.constants.O_NOFOLLOW && !!fs.constants.O_DIRECTORY
const denied = () => new Error("private reader unavailable")
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
export const privateUtf8 = (value: Uint8Array) => utf8.decode(value)
export const privateBytes = (value: string) => Buffer.byteLength(value, "utf8")
export function privateComponent(name: string): boolean {
  return !!name && name !== "." && name !== ".." && !/[/\\\p{Cc}\p{Cs}]/u.test(name)
}
function absolute(path: string): string[] {
  if (typeof path !== "string" || !path.startsWith("/") || privateBytes(path) > 1024) throw denied()
  if (path === "/") return []
  const parts = path.slice(1).split("/")
  if (!parts.every(privateComponent)) throw denied()
  return parts
}
const fdPath = (fd: number, name: string) => `/proc/self/fd/${fd}/${name}`
function mountId(fd: number): string {
  // readFileSync('/proc/self/fd/N') and Bun.file are intentionally avoided.
  const info = fs.openSync(`/proc/self/fdinfo/${fd}`, fs.constants.O_RDONLY)
  try {
    const buffer = Buffer.alloc(4096)
    const n = fs.readSync(info, buffer, 0, buffer.length, 0)
    const id = /^mnt_id:\s*(\d+)$/m.exec(buffer.subarray(0, n).toString("ascii"))?.[1]
    if (!id || n === buffer.length) throw denied()
    return id
  } finally { fs.closeSync(info) }
}
function metadata(fd: number): PrivateFileMetadata {
  const s = fs.fstatSync(fd, { bigint: true })
  return { dev: s.dev, ino: s.ino, mount: mountId(fd), mode: s.mode, uid: s.uid, nlink: s.nlink, size: s.size, ctimeNs: s.ctimeNs, mtimeNs: s.mtimeNs }
}
export function samePrivateIdentity(a: PrivateFileMetadata, b: PrivateFileMetadata): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.mount === b.mount
}
export function samePrivateMetadata(a: PrivateFileMetadata, b: PrivateFileMetadata): boolean {
  return samePrivateIdentity(a, b) && a.mode === b.mode && a.uid === b.uid && a.nlink === b.nlink && a.size === b.size && a.ctimeNs === b.ctimeNs && a.mtimeNs === b.mtimeNs
}
function directory(meta: PrivateFileMetadata): boolean { return (meta.mode & 0o170000n) === 0o040000n }
function ordinary(meta: PrivateFileMetadata): boolean { return (meta.mode & 0o170000n) === 0o100000n && meta.nlink === 1n }
const flags = () => fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK

/** Trusted caller primitive, not a grant or authorization decision. Children
 * borrow their parent's lifetime; close children before parents. */
export class PrivateDirectory {
  #fd: number
  readonly metadata: PrivateFileMetadata
  private constructor(fd: number, readonly parent?: PrivateDirectory, readonly name?: string, readonly sameMount = true) {
    this.#fd = fd
    this.metadata = metadata(fd)
    if (!directory(this.metadata) || (parent && sameMount && !samePrivateIdentityMount(parent.metadata, this.metadata))) throw denied()
  }
  private static adopt(fd: number, parent?: PrivateDirectory, name?: string, sameMount = true): PrivateDirectory {
    try { return new PrivateDirectory(fd, parent, name, sameMount) }
    catch (error) { fs.closeSync(fd); throw error }
  }
  static systemRoot(): PrivateDirectory {
    if (!privateNotesSupported()) throw denied()
    return this.adopt(fs.openSync("/", flags() | fs.constants.O_DIRECTORY))
  }
  private get fd(): number { if (this.#fd < 0) throw denied(); return this.#fd }
  child(name: string, sameMount = true): PrivateDirectory {
    if (!privateComponent(name)) throw denied()
    return PrivateDirectory.adopt(fs.openSync(fdPath(this.fd, name), flags() | fs.constants.O_DIRECTORY), this, name, sameMount)
  }
  file(name: string): PrivateFile {
    if (!privateComponent(name)) throw denied()
    // Refuse known special entries before open, then check the opened object
    // again. O_NONBLOCK prevents FIFO substitution from hanging the process.
    const path = fdPath(this.fd, name)
    const before = fs.lstatSync(path, { bigint: true })
    if (!before.isFile() || before.nlink !== 1n) throw denied()
    const file = PrivateFile.adopt(fs.openSync(path, flags()), this, name)
    if (file.metadata.dev !== before.dev || file.metadata.ino !== before.ino || file.metadata.ctimeNs !== before.ctimeNs) { file.close(); throw denied() }
    return file
  }
  hasGit(): boolean {
    try { fs.lstatSync(fdPath(this.fd, ".git")); return true }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error }
  }
  stat(name: string): fs.BigIntStats {
    if (!privateComponent(name)) throw denied()
    return fs.lstatSync(fdPath(this.fd, name), { bigint: true })
  }
  names(): fs.Dir {
    // A slash avoids runtimes treating a bare /proc/self/fd/N as a file
    // shortcut. Buffer names preserve invalid UTF-8 for explicit refusal.
    // Node supports this encoding at runtime; @types/bun omits its overload.
    return fs.opendirSync(fdPath(this.fd, "."), { encoding: "buffer" as BufferEncoding, bufferSize: 32 })
  }
  current(): PrivateFileMetadata { return metadata(this.fd) }
  verify(contents = false): void {
    if (!samePrivateIdentity(this.metadata, this.current())) throw denied()
    if (contents && !samePrivateMetadata(this.metadata, this.current())) throw denied()
    if (this.parent) {
      this.parent.verify()
      const fresh = this.parent.child(this.name!, this.sameMount)
      try { if (!samePrivateIdentity(this.metadata, fresh.metadata)) throw denied() }
      finally { fresh.close() }
    }
  }
  close(): void { if (this.#fd >= 0) { const fd = this.#fd; this.#fd = -1; fs.closeSync(fd) } }
}
function samePrivateIdentityMount(a: PrivateFileMetadata, b: PrivateFileMetadata) { return a.dev === b.dev && a.mount === b.mount }

export class PrivateFile {
  #fd: number
  readonly metadata: PrivateFileMetadata
  private constructor(fd: number, readonly parent: PrivateDirectory, readonly name: string) {
    this.#fd = fd
    this.metadata = metadata(fd)
    if (!ordinary(this.metadata) || !samePrivateIdentityMount(parent.metadata, this.metadata)) throw denied()
  }
  static adopt(fd: number, parent: PrivateDirectory, name: string): PrivateFile {
    try { return new PrivateFile(fd, parent, name) }
    catch (error) { fs.closeSync(fd); throw error }
  }
  verify(): void {
    if (this.#fd < 0 || !samePrivateMetadata(this.metadata, metadata(this.#fd))) throw denied()
    this.parent.verify()
    const fresh = this.parent.file(this.name)
    try { if (!samePrivateMetadata(this.metadata, fresh.metadata)) throw denied() }
    finally { fresh.close() }
  }
  async read(maxBytes: number, checkpoint: () => Promise<void> = privateYield, consumed: (bytes: number) => void = () => {}): Promise<Buffer> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || this.metadata.size > BigInt(maxBytes)) throw denied()
    this.verify()
    const size = Number(this.metadata.size)
    const result = Buffer.alloc(size)
    for (let offset = 0; offset < size;) {
      await checkpoint()
      this.verify()
      const n = fs.readSync(this.#fd, result, offset, Math.min(64 * 1024, size - offset), offset)
      consumed(n)
      if (!n) throw denied()
      offset += n
    }
    this.verify()
    return result
  }
  close(): void { if (this.#fd >= 0) { const fd = this.#fd; this.#fd = -1; fs.closeSync(fd) } }
}
export const privateYield = () => new Promise<void>((resolve) => setImmediate(resolve))

/** Holds every canonical ancestor. Crossing mounts on the way to a selected
 * root is valid; children below that root must stay on its own mount. */
export class PrivateRoot {
  private constructor(readonly path: string, readonly directory: PrivateDirectory, private readonly ancestors: PrivateDirectory[]) {}
  static pin(path: string): PrivateRoot {
    const parts = absolute(path)
    const held: PrivateDirectory[] = []
    try {
      let dir = PrivateDirectory.systemRoot(); held.push(dir)
      for (const name of parts) { dir = dir.child(name, false); held.push(dir) }
      const root = new PrivateRoot(path, dir, held)
      root.verify()
      return root
    } catch (error) { for (const dir of held.reverse()) dir.close(); throw error }
  }
  get metadata(): PrivateFileMetadata { return this.directory.metadata }
  verify(): void { this.directory.verify() }
  /** Inspect only. Never reads the workspace key's bytes. */
  keyMetadata(): PrivateFileMetadata {
    this.verify()
    const git = this.directory.child(".git")
    try {
      const key = git.file("atelier-private-reader")
      try {
        key.verify()
        const m = key.metadata
        if (typeof process.geteuid !== "function" || m.uid !== BigInt(process.geteuid()) || (m.mode & 0o7777n) !== 0o600n || (m.size !== 64n && m.size !== 65n)) throw denied()
        return m
      } finally { key.close() }
    } finally { git.close() }
  }
  close(): void { for (const dir of [...this.ancestors].reverse()) dir.close() }
}

/** External grant primitive. Caller owns schema, ownership/mode checks,
 * root overlap policy and authentication. Keep it held until post-check. */
export function pinPrivateFile(path: string): { readonly file: PrivateFile; verify(): void; close(): void } {
  const parts = absolute(path)
  const name = parts.pop()!
  const parent = PrivateRoot.pin("/" + parts.join("/"))
  try {
    const file = parent.directory.file(name)
    return { file, verify: () => file.verify(), close: () => { try { file.close() } finally { parent.close() } } }
  } catch (error) { parent.close(); throw error }
}
