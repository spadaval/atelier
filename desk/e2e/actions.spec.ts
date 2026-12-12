import { expect, test, type Page } from "@playwright/test";
import { answers, codexChild, live, planPr, type World } from "./fixtures";
import { expectFits, expectOnlyTheActions, load, serve } from "./helpers";

let world: World;

test.beforeEach(async ({ page }) => {
  world = await serve(page);
});

test.afterEach(async () => {
  // Every action and session the app sent carried the app's header, to the two routes that take them.
  for (const sent of world.sent) {
    expect(sent.header).toBe("1");
    expect(["/api/action", "/api/sessions"]).toContain(sent.path);
  }
});

const details = (page: Page, name: "Mission details" | "Item details") => page.getByRole("complementary", { name });
const agents = (page: Page, name: "Mission details" | "Item details") => details(page, name).locator("section.card").filter({ has: page.getByRole("heading", { name: "Agents" }) });

test("a mission's page shows its agents: live threads link to T3 Code, others are named whole", async ({ page }) => {
  await load(page, "/r/atelier/mission/atelier-z4cr");
  const card = agents(page, "Mission details");
  const running = card.getByTestId("agent").filter({ hasText: live.uwxy.title });
  await expect(running.getByRole("link", { name: live.uwxy.title })).toHaveAttribute("href", live.uwxy.link);
  await expect(running).toContainText("Implementer");
  await expect(running).toContainText("Running");
  await expect(running).toContainText("claude-opus-5-5");
  await expect(running.getByRole("link", { name: "atelier-uwxy", exact: true })).toHaveAttribute("href", "/r/atelier/item/atelier-uwxy");
  await expect(card.getByTestId("agent").filter({ hasText: live.asking.title })).toContainText("Waiting on a person");
  const reviewer = card.getByTestId("agent").filter({ hasText: codexChild });
  await expect(reviewer).toContainText("Reviewer");
  await expect(reviewer).toContainText("not running in T3 Code");
  // The identity is whole on the page, and in no link.
  await expect(reviewer.locator(".ident")).toHaveText(codexChild);
  await expect(reviewer.locator(".ident")).toHaveAttribute("title", codexChild);
  const hrefs = await page.locator("a").evaluateAll((links) => links.map((a) => a.getAttribute("href") ?? ""));
  for (const href of hrefs) expect(href).not.toContain("review-child");
  await expect(card.getByTestId("t3-note")).toHaveCount(0);
  await expectOnlyTheActions(page);
});

test("when T3 Code cannot be reached a mission's and an item's pages render and say threads are unavailable", async ({ page }) => {
  for (const path of ["/r/atelier/mission/atelier-qr5s", "/r/atelier/item/atelier-u1ko"]) {
    await load(page, path);
    const card = agents(page, path.includes("mission") ? "Mission details" : "Item details");
    await expect(card.getByTestId("t3-note")).toContainText("Threads are unavailable: T3 Code cannot be reached.");
    await expect(card.getByTestId("t3-note")).toContainText("connection refused");
    // Not known to be stopped either: no claim about T3 Code beyond the note.
    await expect(card.getByTestId("agent")).toContainText(codexChild);
    await expect(card.getByTestId("agent")).not.toContainText("not running");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
});

test("an item's page shows its agents, and an open item with none says no thread has started it", async ({ page }) => {
  await load(page, "/r/atelier/item/atelier-uwxy");
  const card = agents(page, "Item details");
  await expect(card.getByRole("link", { name: live.uwxy.title })).toHaveAttribute("href", live.uwxy.link);
  await expect(card.getByTestId("agent").filter({ hasText: codexChild })).toContainText("not running in T3 Code");
  await load(page, "/r/atelier/item/atelier-psjw");
  await expect(agents(page, "Item details")).toContainText("No thread has started this item.");
  await expect(agents(page, "Item details").getByTestId("agent")).toHaveCount(0);
});

test("the live-threads page lists T3 Code's threads with what each holds, and a repository's only its own", async ({ page }) => {
  await load(page, "/agents");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("3 threads are working, and 1 waits on a person.");
  const working = page.getByRole("region", { name: "Working on missions and items" });
  const uwxy = working.getByTestId("thread").filter({ hasText: live.uwxy.title });
  await expect(uwxy.getByRole("link", { name: live.uwxy.title })).toHaveAttribute("href", live.uwxy.link);
  await expect(uwxy.getByRole("link", { name: "atelier-uwxy", exact: true })).toHaveAttribute("href", "/r/atelier/item/atelier-uwxy");
  await expect(uwxy).toContainText("Implementer on");
  await expect(uwxy.getByRole("link", { name: "#131 open" })).toHaveAttribute("href", "https://github.com/spadaval/atelier/pull/131");
  const lor = working.getByTestId("thread").filter({ hasText: live.lor.title });
  await expect(lor.getByRole("link", { name: "lor-h4bt", exact: true })).toHaveAttribute("href", "/r/lor/mission/lor-h4bt");
  await expect(page.getByRole("region", { name: "Holding nothing in the records" })).toContainText(live.free.title);
  await expect(page.locator(".page")).not.toContainText(/effort|context|token/i);
  await expectOnlyTheActions(page);

  await page.getByRole("navigation", { name: "Repositories" }).getByRole("link", { name: "atelier" }).click();
  await expect(page).toHaveURL(/\/r\/atelier\/agents$/);
  await expect(page.getByTestId("thread")).toHaveCount(2);
  await expect(page.locator(".page")).not.toContainText(live.lor.title);
  await expect(page.locator(".page")).not.toContainText(live.free.title);
  await expectFits(page);
});

test("the inbox lists the threads waiting on a person, each linking to T3 Code", async ({ page }) => {
  await load(page, "/inbox");
  const atelier = page.getByRole("region", { name: "atelier" });
  const waiting = atelier.getByTestId("thread");
  await expect(waiting).toHaveCount(1);
  await expect(waiting.getByRole("link", { name: live.asking.title })).toHaveAttribute("href", live.asking.link);
  await expect(waiting).toContainText("Waiting on a person");
  await expect(waiting.getByRole("link", { name: "atelier-aab1", exact: true })).toHaveAttribute("href", "/r/atelier/item/atelier-aab1");
});

test("a proposed plan's page shows its branch, pull request and last round, and Stop asks for a reason before it sends", async ({ page }) => {
  await load(page, "/r/atelier/mission/atelier-295u");
  await expect(page.getByTestId("status")).toHaveText("Proposed");
  await expect(page.getByTestId("read-from")).toHaveText("Read from origin/atelier-295u");
  await expect(page.locator(".paper-head").getByTestId("pull-request")).toHaveAttribute("href", planPr.url);
  await expect(page.getByTestId("round")).toContainText("Round 1: approved (gpt-6.1-sol), changes asked (grok-4.6).");
  await expect(page.getByTestId("plan-change")).toContainText("This plan is on origin/atelier-295u. Round 1: 2 of 2 verdicts counted, its 2 findings: 1 fixed, 1 unanswered.");
  await expect(page.getByTestId("plan-change")).toContainText("1-bbbb.2 has no answer from the planner yet: The checklist has no owner");
  await expect(page.getByRole("link", { name: "Inbox" })).toContainText("5");
  await page.getByRole("button", { name: "Stop this plan" }).click();
  const form = page.getByRole("form", { name: "Stop this plan" });
  await expect(form.getByRole("button", { name: "Yes, stop it" })).toBeDisabled();
  expect(world.sent).toEqual([]);
  await expectOnlyTheActions(page);
  await form.getByRole("textbox").fill("Not this month");
  await form.getByRole("button", { name: "Yes, stop it" }).click();
  await expect(page.getByTestId("status")).toHaveText("Stopped");
  expect(world.sent).toEqual([{ path: "/api/action", header: "1", body: { action: "stop", repo: "atelier", id: "atelier-295u", reason: "Not this month" } }]);
  const done = page.getByTestId("done");
  await expect(done).toContainText("You stopped this plan, committed as 76cbb6c0.");
  await expect(done).toContainText("closed its pull request");
  await expect(page.getByRole("button", { name: "Stop this plan" })).toHaveCount(0);
  await expect(page.locator(".banner.quiet")).toContainText("Not this month");
  // The rest of the app is read again too: the inbox no longer lists the plan.
  await expect(page.getByRole("link", { name: "Inbox" })).toContainText("4");
});

test("Not yet sends no stop, and an open mission offers no stop action, only the commands that stop it", async ({ page }) => {
  await load(page, "/r/atelier/mission/atelier-295u");
  await page.getByRole("button", { name: "Stop this plan" }).click();
  await page.getByRole("button", { name: "Not yet" }).click();
  await expect(page.getByRole("button", { name: "Stop this plan" })).toBeVisible();
  expect(world.sent).toEqual([]);

  await load(page, "/r/atelier/mission/atelier-z4cr");
  await expect(page.getByTestId("status")).toHaveText("Agreed");
  await expect(page.getByRole("button", { name: "Stop this plan" })).toHaveCount(0);
  const how = page.getByTestId("stop");
  await how.getByText("How to stop this mission").click();
  await expect(how.locator("pre")).toContainText('atelier drop atelier-z4cr --reason "<why>"');
  await expect(how.locator("pre")).toContainText("atelier merge");
  await expectFits(page);
});

test("a proposed plan's banner says what its merge waits for, and that it can merge once its split round is answered", async ({ page }) => {
  // Both verdicts are in and one finding has no answer.
  await load(page, "/r/atelier/mission/atelier-295u");
  await expect(page.getByTestId("stop")).toContainText("It merges once two reviewers have given a verdict on its first round, its planner has answered each finding they asked to fix, and you have given your go-ahead on the plan as it stands, and its items start after that.");
  await expect(page.getByTestId("plan-change").getByTestId("standing")).toHaveText("waits for 1 answer");
  // One approved, one asked for changes, and every finding is answered: nothing asks for another approval.
  await load(page, "/r/atelier/mission/atelier-pr0x");
  await expect(page.getByTestId("plan-change").getByTestId("standing")).toHaveText("ready to merge");
  await expect(page.getByTestId("stop")).toContainText("Its reviews, its planner's answers and your go-ahead are complete, so it can merge now, and its items start after that.");
  await expect(page.getByTestId("stop")).not.toContainText("approve");
  await expect(page.getByTestId("stop")).not.toContainText("It merges once");
  // A plan proposed on an item's branch has both verdicts and cannot merge there: the banner says
  // so, and does not say reviews or answers would merge it.
  const refused = "It is on the branch of item atelier-fi01, and an item's branch changes no plan: `atelier merge` refuses it there, whatever its reviews. A mission is planned on its own branch or a backlog branch.";
  world.missionPages["atelier-k9rf"].mission.branch = "origin/atelier-fi01";
  world.missionPages["atelier-k9rf"].plan_changes = [{ ...world.missionPages["atelier-pr0x"].plan_changes[0], branch: "origin/atelier-fi01", ready: false, refused }];
  await load(page, "/r/atelier/mission/atelier-k9rf");
  await expect(page.getByTestId("plan-change").getByTestId("standing")).toHaveText("cannot merge from this branch");
  await expect(page.getByTestId("plan-change")).toContainText("2 of 2 verdicts counted");
  await expect(page.getByTestId("stop")).toContainText(`This plan is proposed. ${refused} Stop it if it should not go ahead.`);
  await expect(page.getByTestId("stop")).not.toContainText("It merges once");
  await expect(page.getByTestId("stop")).not.toContainText("can merge now");
  // An item's branch that changes the agreed plan: reviewed, and it cannot merge there.
  await load(page, "/r/atelier/mission/atelier-qr5s");
  const change = page.getByTestId("plan-change");
  await expect(change.getByTestId("standing")).toHaveText("cannot merge from this branch");
  await expect(change).toContainText("`atelier merge` refuses it there, whatever its reviews. An amendment goes on a backlog branch.");
  await expectFits(page);
});

test("a stop pushed whose pull request did not close stays pending and keeps the error and the command that finishes it", async ({ page }) => {
  await load(page, "/r/atelier/mission/atelier-pr0x");
  await page.getByRole("button", { name: "Stop this plan" }).click();
  await page.getByRole("textbox").fill("Not now");
  await page.getByRole("button", { name: "Yes, stop it" }).click();
  await expect(page.getByTestId("status")).toHaveText("Stop not published yet");
  const stop = page.getByTestId("stop");
  await expect(stop).toContainText("pull request #413 is closed");
  await expect(stop).not.toContainText("once it is pushed");
  const done = stop.getByTestId("done");
  await expect(done).toContainText("Your stop is written as 88aa0000 and not finished.");
  await expect(done).toContainText("its pull request was not closed: gh pr close failed: HTTP 403");
  await expect(done).toContainText("gh pr close atelier-pr0x");
  await expect(page.getByText("You stopped this plan")).toHaveCount(0);
  await expectFits(page);
});

test("a stop someone else wrote shows as pending, naming the branch it waits on", async ({ page }) => {
  await load(page, "/r/atelier/mission/atelier-st0p");
  await expect(page.getByTestId("status")).toHaveText("Stop not published yet");
  await expect(page.getByTestId("stop")).toContainText("It is on origin/backlog/stop-atelier-st0p, and counts once that branch merges.");
  await expect(page.getByRole("button", { name: "Stop this plan" })).toHaveCount(0);
});

test("a refused stop shows the refusal's text and next step as given, and nothing else changes", async ({ page }) => {
  await load(page, "/r/atelier/mission/atelier-k9rf");
  await page.getByRole("button", { name: "Stop this plan" }).click();
  await page.getByRole("textbox").fill("Changed my mind");
  await page.getByRole("button", { name: "Yes, stop it" }).click();
  const refusal = page.getByRole("alert");
  await expect(refusal).toContainText(answers.stopRefused.text);
  await expect(refusal).toContainText(answers.stopRefused.next);
  await expect(page.getByTestId("status")).toHaveText("Proposed");
  await expect(page.getByRole("button", { name: "Stop this plan" })).toBeVisible();
  await expectFits(page);
});

test("a mission's page starts a planning session and links to its thread, or shows the refusal as given", async ({ page }) => {
  await load(page, "/r/atelier/mission/atelier-z4cr");
  await page.getByRole("button", { name: "Start a planning session" }).click();
  expect(world.sent).toEqual([]);
  await page.getByRole("group", { name: "Confirm starting a planning session" }).getByRole("button", { name: "Yes, start it" }).click();
  await expect(page.getByTestId("started").getByRole("link", { name: "Open the thread" })).toHaveAttribute("href", answers.started.link);
  expect(world.sent).toEqual([{ path: "/api/sessions", header: "1", body: { repo: "atelier", mission: "atelier-z4cr" } }]);
  await expect(page.getByRole("button", { name: "Start a planning session" })).toHaveCount(0);

  await load(page, "/r/atelier/mission/atelier-qr5s");
  await page.getByRole("button", { name: "Start a planning session" }).click();
  await page.getByRole("button", { name: "Yes, start it" }).click();
  await expect(page.getByRole("alert")).toContainText(answers.sessionRefused.text);
  await expect(page.getByRole("button", { name: "Start a planning session" })).toBeVisible();
  await expectFits(page);
});
