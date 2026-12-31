// The modules the binary supplies to a repository's `atelier.ts`.
let project: Promise<void> | undefined
let workflows: Promise<void> | undefined

type Supplied = Readonly<Record<string, Record<string, unknown>>>

async function supply(name: string, load: () => Promise<Supplied>): Promise<void> {
  const supplied = await load()
  await Bun.plugin({
    name,
    setup(build) {
      for (const [module, exports] of Object.entries(supplied)) build.module(module, () => ({ exports, loader: "object" }))
    },
  })
}

/**
 * Makes `atelier` importable from any file in this process and, with `kinds`,
 * `@atelier/workflows` and `effect`, which take most of the time to load. A
 * later call with `kinds` adds what an earlier one left out. Both load before
 * the plugin that supplies them exists, since from then on their own import
 * of `effect` would name the plugin's.
 */
export async function registerSdk(kinds: boolean): Promise<void> {
  await (project ??= supply("atelier-project", async () => ({ atelier: { ...(await import("@atelier/core/define")) } })))
  if (kinds) await (workflows ??= supply("atelier-workflows", async () => ({ effect: { ...(await import("effect")) }, "@atelier/workflows": { ...(await import("./index.ts")) } })))
}
