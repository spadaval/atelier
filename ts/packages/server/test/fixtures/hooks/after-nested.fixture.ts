// A nested `afterAll` that throws, beside a test that passes: no named test fails (failures.test.ts).
import { afterAll, describe, expect, test } from "bun:test"
void describe
describe("outer", () => {
  describe("inner", () => {
    afterAll(() => { throw new Error("hook") })
    test("passes", () => expect(1).toBe(1))
  })
})
