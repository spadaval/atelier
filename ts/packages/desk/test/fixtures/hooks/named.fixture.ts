// Named tests that fail, at the top level and in suites, beside one that passes (failures.test.ts).
import { describe, expect, test } from "bun:test"
test("top fails", () => expect(1).toBe(2))
describe("outer", () => {
  describe("inner", () => {
    test("nested fails", () => expect(1).toBe(2))
  })
})
test("passes", () => expect(1).toBe(1))
