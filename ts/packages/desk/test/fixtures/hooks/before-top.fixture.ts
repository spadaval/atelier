// A top `beforeAll` that throws, beside a test that passes: no named test fails (failures.test.ts).
import { beforeAll, describe, expect, test } from "bun:test"
void describe
beforeAll(() => { throw new Error("hook") })
test("passes", () => expect(1).toBe(1))
