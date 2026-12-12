import { afterAll, expect, test } from "bun:test"
import { Effect } from "effect"
import { Fixture } from "../../core/test/fixture.ts"
import { run } from "../src/main.ts"

const f = new Fixture()
afterAll(() => f.dispose())
f.item("t-a", { priority: "high" }).item("t-bad", { extra: "surprise: 1" }).commit()
f.onBranch("t-b", (x) => x.item("t-b", { status: "building", implementers: ["me"] }))

const cli = (...args: string[]) => Effect.runPromise(run([...args, "--repo", f.dir], { T3CODE_THREAD_ID: "me" }))

test("status --json is the versioned orientation for the caller", async () => {
  const { out, code } = await cli("status", "--json")
  const o = JSON.parse(out)
  expect([o.schema, o.version, o.caller, code]).toEqual(["atelier.orientation", 2, "me", 0])
  expect(o.held.map((e: { id: string }) => e.id)).toEqual(["t-b"])
  expect(o.startable.map((e: { id: string }) => e.id)).toEqual(["t-a"])
  expect(o.problems.length).toBe(1)
})

test("status text names what the caller holds and its next command", async () => {
  const { out } = await cli("status", "--thread", "me")
  expect(out).toContain("You hold:\n  t-b (building")
  expect(out).toContain("next: atelier-next submit, once:")
  expect(out).toContain("Records that do not read (1)")
})

test("show reads an item from its branch, and check fails on a record that does not read", async () => {
  expect((await cli("show", "t-b")).out).toContain("read from t-b")
  const check = await cli("check", "--json")
  expect(check.code).toBe(1)
  expect(JSON.parse(check.out).problems[0].file).toBe(".atelier/items/t-bad/item.md")
})

test("an unknown command and an unreadable identity are refused", async () => {
  await expect(cli("frobnicate")).rejects.toThrow()
  await expect(Effect.runPromise(run(["status", "--thread", "a: b", "--repo", f.dir], {}))).rejects.toThrow()
})
