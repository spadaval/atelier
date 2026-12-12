// Text for a person or an agent. It only words what @atelier/core decided.
import { type Condition, type Disputes, type Ending, type Entry, type MissionSummary, type MissionView, type Orientation, type PlanAuthorization, type Problem, blockerSatisfied, isFinished } from "@atelier/core"

const status = (s: string) => s.replace("_", " ")

function flags(e: Entry): string {
  const parts: string[] = [status(e.status), e.priority]
  if (e.proposed) parts.push(`proposed on ${e.source}`)
  else if (e.source !== "base") parts.push(`on ${e.source}`)
  if (e.status === "open") {
    if (e.readiness === "startable") parts.push("can start now")
    else if (e.readiness === "needs human") parts.push("waits on a human")
    else if (e.readiness === "blocked") {
      const waiting = e.blockers.filter((b) => !blockerSatisfied(b.status))
      parts.push(`blocked by ${waiting.map((b) => `${b.id} (${b.status ? status(b.status) : "not found"})`).join(", ")}`)
    } else if (e.readiness === "mission inactive") parts.push(`its mission ${e.mission} is not agreed`)
    else if (e.readiness === "branch exists") parts.push("a branch named for it exists")
  } else if (e.holder && !isFinished(e.status)) parts.push(`held by ${e.holder}`)
  if (e.ended && e.ended.how !== "unknown") parts.push(ended(e.ended))
  if (e.status === "approved" && e.fixes.length) parts.push(`${e.fixes.length} condition${e.fixes.length === 1 ? "" : "s"} open`)
  if (e.decisions.length) parts.push(`decision owed by ${[...new Set(e.decisions.map((d) => d.by))].join(" and ")}`)
  return parts.join(", ")
}

/** How a done item ended, in words; `unknown` where history does not establish it. */
function ended(x: Ending): string {
  switch (x.how) {
    case "merged":
      return `merged from ${x.branch} at ${x.commit.slice(0, 12)}`
    case "closed":
      return `closed at ${x.commit.slice(0, 12)}`
    case "carried":
      return `carried by ${x.branch} at ${x.commit.slice(0, 12)}`
    case "unknown":
      return "how it ended is unknown"
  }
}

const line = (e: Entry, indent = "  ") => `${indent}${e.id} (${flags(e)}): ${e.title}`
const conditions = (cs: readonly Condition[], indent: string) => cs.map((c) => `${indent}- ${c.message}${c.decision ? ` [decision: ${c.resolver}]` : ""}`)

function nextLines(e: Entry, indent: string): string[] {
  const out: string[] = []
  if (e.next) {
    out.push(`${indent}next: ${e.next.command}${e.next.unmet.length ? ", once:" : ""}`)
    out.push(...conditions(e.next.unmet, indent + "  "))
  } else if (e.status === "in_review" && e.holds) out.push(`${indent}waiting on review${e.reviewer ? ` by ${e.reviewer}` : ""}`)
  for (const d of e.decisions) out.push(`${indent}decision owed by the ${d.by}: ${d.message}`)
  for (const m of e.malformed) out.push(`${indent}malformed response: ${m}`)
  return out
}

function missionLine(m: MissionSummary) {
  return `Mission ${m.id} (${m.state}${m.lead ? `, led by ${m.lead}` : ""}${m.source !== "base" ? `, on ${m.source}` : ""}): ${m.title}`
}

function disputes(d: Disputes, indent: string): string[] {
  const out: string[] = []
  for (const r of d.rebuttals)
    out.push(`${indent}${r.item} ${r.finding} rebutted: ${r.fact}${r.judged.length ? ` (${r.judged.map((j) => `${j.by}: ${j.judged}`).join("; ")})` : " (not judged yet)"}`)
  for (const s of d.splitPlanRounds)
    out.push(`${indent}${s.mission} plan, round ${s.round}: ${s.reviews.map((r) => `${r.review} ${r.verdict} by ${r.reviewer ?? "?"}${r.model ? `, ${r.model}` : ""}`).join("; ")}`)
  for (const x of d.declined) out.push(`${indent}${x.mission} plan finding ${x.finding} declined: ${x.reason}`)
  for (const n of d.notBuilt) out.push(`${indent}${n.item} ${n.finding} not built, for the lead: ${n.reason}`)
  return out
}

function problemLines(ps: readonly Problem[]): string[] {
  return ps.map((p) => `  ${p.file}: ${p.field}: ${p.message}`)
}

export const render = {
  status(o: Orientation): string {
    const out: string[] = [`You are ${o.caller}. Read ${o.repository.base} at ${o.repository.baseTip.slice(0, 12)}${o.repository.branches ? " and this clone's branches" : " alone"}.`]
    // One line per role, in the words the session hooks and Pi's extension read.
    for (const e of o.held) out.push(`You are the implementer of ${e.id} (thread ${o.caller}).`)
    for (const e of o.reviewing) out.push(`You are the reviewer of ${e.id} (thread ${o.caller}).`)
    for (const r of o.reviewingPlans)
      out.push(
        `You are the reviewer of ${r.mission.id} (thread ${o.caller}), its plan, round ${r.round}.`,
        `  Review file: ${r.path}, of the plan at ${r.commit.slice(0, 12)}`,
        `  next: write its Summary and findings, then ${r.command}. atelier review ${r.mission.id} prints the brief again.`,
      )
    for (const p of o.planning) {
      out.push(`You planned mission ${p.mission.id} (proposed, on ${p.mission.source}): ${p.mission.title}`)
      out.push(`  Round 1 verdicts: ${p.firstRoundVerdicts} of 2.${p.pending.length ? ` Open: ${p.pending.map((x) => `${x.review} by ${x.reviewer ?? "?"}`).join(", ")}.` : ""}`)
      out.push(`  next: ${p.next.message}${p.next.command ? `:\n    ${p.next.command}` : "."}`)
    }
    if (o.held.length) {
      out.push("You hold:")
      for (const e of o.held) out.push(line(e), ...nextLines(e, "    "))
    }
    if (o.reviewing.length) {
      out.push("You review:")
      for (const e of o.reviewing) out.push(line(e), ...nextLines(e, "    "))
    }
    for (const v of o.led) {
      out.push(`You lead mission ${v.mission.id}: ${v.mission.title}`, `  ${missionLine(v.mission)}`)
      for (const e of v.items) out.push(line(e), ...e.decisions.map((d) => `    decision owed by the ${d.by}: ${d.message}`))
      const ds = disputes(v.disputes, "    ")
      if (ds.length) out.push("  Disputed:", ...ds)
      if (v.closable) out.push(`  Every item is finished and the Result is written: atelier close ${v.mission.id}`)
    }
    if (!o.held.length && !o.reviewing.length && !o.reviewingPlans.length && !o.planning.length && !o.led.length) out.push("You hold nothing.")
    out.push(`Can start now (${o.startable.length}):`, ...o.startable.slice(0, 5).map((e) => line(e)))
    if (o.startable.length > 5) out.push(`  and ${o.startable.length - 5} more: atelier list`)
    if (o.cannotStart.length) out.push(`Cannot start yet (${o.cannotStart.length}):`, ...o.cannotStart.map((e) => line(e)))
    if (o.waitingOnHuman.length) out.push("Waiting on a human:", ...o.waitingOnHuman.map((e) => line(e)))
    // An item in review that this thread may review keeps its command here, as
    // the Rust tool's `Then: atelier review <id>` did: a thread that holds
    // nothing is otherwise not told the review waits on someone like it.
    // No other next action of another thread's item is printed, so a take-over
    // is never suggested to a bystander.
    if (o.started.length)
      out.push("Held by other threads:", ...o.started.flatMap((e) => (e.next?.action === "review" ? [line(e), ...nextLines(e, "    ")] : [line(e)])))
    if (o.proposed.items.length || o.proposed.missions.length)
      out.push("Proposed on unmerged branches:", ...o.proposed.missions.map((m) => "  " + missionLine(m)), ...o.proposed.items.map((e) => line(e)))
    if (o.missionsInProgress.length) out.push("Missions in progress:", ...o.missionsInProgress.map((m) => "  " + missionLine(m)))
    if (o.droppedWhileStarted.length)
      out.push("Dropped on the base while started; nothing is left to do on them:", ...o.droppedWhileStarted.map((d) => `  ${d.id}: ${d.title}`))
    if (o.droppedOnBranch.length) out.push("Dropped on their branch, still open on the base:", ...o.droppedOnBranch.map((d) => `  ${d.id}: ${d.title}`))
    if (o.deferred.length)
      out.push(
        `Deferred findings of done items nobody has settled (${o.deferred.length}); take one into an item with atelier new "<title>" --from <finding>, or drop it with atelier drop <finding> --reason "<why>":`,
        ...o.deferred.slice(0, 5).map((d) => `  ${d.finding}: ${d.title}`),
        ...(o.deferred.length > 5 ? [`  and ${o.deferred.length - 5} more: atelier status --json lists them`] : []),
      )
    if (o.problems.length) out.push(`Records that do not read (${o.problems.length}), left out above:`, ...problemLines(o.problems))
    return out.join("\n")
  },

  item(e: Entry, reviews: readonly { review: string; commit: string; reviewers: readonly string[]; verdict: string | null }[]): string {
    const out = [line(e, ""), `  read from ${e.source}${e.mission ? `, mission ${e.mission}` : ""}`]
    if (e.labels.length) out.push(`  labels: ${e.labels.join(", ")}`)
    if (e.ended) out.push(`  ended: ${ended(e.ended)}`)
    if (e.blockers.length) out.push(`  blocked by: ${e.blockers.map((b) => `${b.id} (${b.status ? status(b.status) : "not found"})`).join(", ")}`)
    for (const r of reviews) out.push(`  review ${r.review} of ${r.commit.slice(0, 12)} by ${r.reviewers.at(-1) ?? "?"}: ${r.verdict ?? "no verdict yet"}`)
    out.push(...nextLines(e, "  "))
    if (e.needs.length) out.push("  its holder's next step needs:", ...conditions(e.needs, "    "))
    if (e.fixes.length) out.push("  open conditions:", ...conditions(e.fixes, "    "))
    for (const d of e.deferred) out.push(`  deferred finding ${d.finding}, not yet taken into an item or dropped: ${d.title}`)
    return out.join("\n")
  },

  mission(v: MissionView): string {
    const out = [missionLine(v.mission)]
    for (const r of v.planReviews) out.push(`  plan review ${r.review}: ${r.verdict ?? "no verdict yet"} by ${r.reviewer ?? "?"}`)
    for (const u of v.unanswered) out.push(`  plan finding ${u.finding} has no answer: ${u.title}`)
    for (const e of v.items) out.push(line(e))
    const ds = disputes(v.disputes, "    ")
    if (ds.length) out.push("  Disputed:", ...ds)
    if (v.closable) out.push(`  Ready to close: atelier close ${v.mission.id}`)
    return out.join("\n")
  },

  list(entries: readonly Entry[], missions: readonly MissionSummary[]): string {
    const out: string[] = []
    const ids = [...new Set(entries.map((e) => e.mission ?? ""))].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : a < b ? -1 : 1))
    for (const id of ids) {
      const m = missions.find((x) => x.id === id)
      out.push(id === "" ? "In no mission:" : m ? missionLine(m) : `Mission ${id} (not found)`)
      for (const e of entries.filter((x) => (x.mission ?? "") === id).sort((a, b) => (a.id < b.id ? -1 : 1))) out.push(line(e))
    }
    return out.join("\n") || "Nothing."
  },

  authorization(a: PlanAuthorization): string {
    if (a.authorized)
      return a.source === "go-ahead" && a.goAhead
        ? `${a.mission}'s plan is authorized: ${a.goAhead.from} gave the go-ahead for it at ${a.goAhead.commit.slice(0, 12)}${a.goAhead.relayedBy ? `, relayed by ${a.goAhead.relayedBy}` : ""}: ${a.goAhead.direction}`
        : `${a.mission}'s plan is authorized: it merged under the earlier rule, with no recorded go-ahead.`
    const out = [`${a.mission}'s plan is not authorized yet:`, ...conditions(a.conditions, "  ")]
    for (const r of a.reviews) out.push(`  plan review ${r.review}: ${r.verdict ?? "no verdict yet"} by ${r.reviewer ?? "?"}${r.independent ? "" : " (planned it, so it does not count)"}`)
    return out.join("\n")
  },

  /** `list --disputed`: what waits on a judgment, across every mission or one. */
  disputed(d: Disputes): string {
    const lines = disputes(d, "  ")
    return lines.length ? ["Disputed:", ...lines].join("\n") : "Nothing is disputed."
  },

  /** `list --deferred`: each done item's deferred finding nobody has taken into an item or dropped. */
  deferred(found: readonly { finding: string; title: string }[]): string {
    return found.length ? ["Deferred findings of done items that nobody has settled:", ...found.map((d) => `  ${d.finding}: ${d.title}`)].join("\n") : "No deferred finding is unsettled."
  },

  problems(ps: readonly Problem[]): string {
    return ["Records that do not read:", ...problemLines(ps)].join("\n")
  },
}
