// The version every executable built from `ts/` prints. It is read from one
// place, the `version` of `ts/package.json`, and `bun build --compile` fixes
// it in the executable.
import root from "../../../package.json" with { type: "json" }

export const VERSION: string = root.version
