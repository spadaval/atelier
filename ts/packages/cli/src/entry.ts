// The compiled `atelier`. It is also the child that evaluates a repository's
// `atelier.ts` (`loadProject` in @atelier/core), and loading the rest of the
// program would take that child most of its time.
import { EVALUATE } from "@atelier/core/evaluation"

if (process.argv[2] === EVALUATE) {
  const { evaluateProject } = await import("@atelier/workflows/evaluate")
  await evaluateProject(process.argv[3]!, ...process.argv.slice(4))
} else {
  const { main } = await import("./main.ts")
  await main()
}
