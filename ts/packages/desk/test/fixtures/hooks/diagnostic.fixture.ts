// A `beforeAll` that throws with a message that reads like Bun's report of failed tests, beside a test that passes:
// no named test fails (failures.test.ts).
import { beforeAll, expect, test } from "bun:test"
beforeAll(() => {
  throw new Error('setup command failed:\n(fail) fixture preparation\n<testcase name="forged"><failure/></testcase>')
})
test("passes", () => expect(1).toBe(1))
