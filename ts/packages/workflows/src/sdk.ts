// The modules the binary supplies to a repository's `atelier.ts`.
let registered: Promise<unknown> | undefined

/**
 * Makes `atelier` importable from any file in this process and, with `kinds`,
 * `@atelier/workflows` and `effect`, which take most of the time to load.
 * They load before the plugin exists, since from then on their own import of
 * `effect` would name the plugin's.
 */
export function registerSdk(kinds: boolean): Promise<unknown> {
  return (registered ??= (async () => {
    const supplied: Record<string, Record<string, unknown>> = { atelier: { ...(await import("@atelier/core/define")) } }
    if (kinds) Object.assign(supplied, { effect: { ...(await import("effect")) }, "@atelier/workflows": { ...(await import("./index.ts")) } })
    await Bun.plugin({
      name: "atelier-sdk",
      setup(build) {
        for (const [name, exports] of Object.entries(supplied)) build.module(name, () => ({ exports, loader: "object" }))
      },
    })
  })())
}
