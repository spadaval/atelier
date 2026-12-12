// The human's actions from the Desk (`POST /api/action`): the stop of a
// mission, the go-ahead for a proposed plan and the answer to an item that
// waits on the human. Each runs `@atelier/core`'s own operation (`drop`,
// `recordGoAhead`, `answerQuestion`) in the Desk's own clone of the
// served repository, never in a served checkout, then publishes the commit
// through the forge's writes (`ForgeWrites`). The served repository is only
// read and fetched.
//
// The Desk acts for the human. Its sessions run as core's `human`, the
// identity core gives the human's authority, and a go-ahead or an answer
// names the configured `caller` as whose it is, with no relay. No
// identity is read from a request. A request reaches this module only from
// the Desk's own app (the header and Origin checks in server.ts); on a
// single-user host those checks keep out browsers and other sites, not a
// local process that can reach loopback (atelier-kmb9).
import { type Condition, type Done, HUMAN, Refused, WriteRefused, answerQuestion, authorizePlan, drop, isStarted, openSession, recordBranch, recordGoAhead, type Session, unagreed, waitsOnHuman } from "@atelier/core"
import { Effect } from "effect"
import { existsSync, mkdirSync, rmSync } from "node:fs"
import { dirname, join } from "node:path"
import type * as Api from "./api.ts"
import { bounded, type ForgeWrites } from "./forge.ts"

const GIT_LIMIT = 120_000

/** A request the Desk's app sends to `POST /api/action`. */
export type ActionBody = Api.ActionRequest | ({ action: "authorize" } & Api.AuthorizeAction) | ({ action: "answer" } & Api.AnswerAction)

/** What an action answers: the app's `ActionResponse`, and on a refusal core's conditions, whole. */
export type ActionAnswer = Api.ActionResponse | (Extract<Api.ActionResponse, { result: "refused" }> & { conditions: readonly Condition[] })

/** A request that does not have the shape of an action: 422, as the Rust service answers it. */
export class Malformed extends Error {}

const FIELDS: Record<string, readonly string[]> = {
  stop: ["action", "repo", "id", "reason"],
  authorize: ["action", "repo", "id", "commit", "direction"],
  answer: ["action", "repo", "id", "words"],
}

/** `value` as an action request, or `Malformed` naming what is wrong: an unknown action, a missing or extra field, or a field that is not a string. */
export function parseAction(value: unknown): ActionBody {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Malformed("an action is a JSON object")
  const o = value as Record<string, unknown>
  const fields = typeof o.action === "string" ? FIELDS[o.action] : undefined
  if (!fields) throw new Malformed(`unknown action ${JSON.stringify(o.action)}: expected one of ${Object.keys(FIELDS).join(", ")}`)
  for (const k of Object.keys(o)) if (!fields.includes(k)) throw new Malformed(`unknown field \`${k}\` in a ${o.action} action`)
  for (const k of fields) if (typeof o[k] !== "string") throw new Malformed(`a ${o.action} action needs \`${k}\` as a string`)
  return o as ActionBody
}

/** A refusal that changed nothing. */
export function refused(text: string, next: string | null = null, conditions: readonly Condition[] = []): ActionAnswer {
  const answer = { result: "refused" as const, rules: conditions.map((c) => c.message), text, next }
  return conditions.length ? { ...answer, conditions } : answer
}

const oneLine = (text: string) => text.trim() !== "" && !/[\n\r]/.test(text)

/** What an action needs besides its request. */
export interface Acting {
  /** The served repository, which is only read and fetched. */
  readonly served: string
  /** Its name, which names the Desk's clone of it. */
  readonly name: string
  /** The Desk's state directory; its clones are under `work-next/`. */
  readonly state: string
  /** The configured caller: whose direction a go-ahead records, and whose answer. */
  readonly caller: string
  /** The forge remote the served repository's base names. */
  readonly remote: string | null
  readonly writes: ForgeWrites | null
  /** The session read from the served repository for this request. */
  readonly session: Session
  /** For tests: runs after the clone is ready and before core writes. */
  readonly beforeWrite?: (clone: string) => Promise<void>
}

/** Where the Desk's clone of repository `name` lives: apart from the Rust service's `work/`, so the two never share one. */
export const cloneDir = (state: string, name: string) => join(state, "work-next", name)

async function git(dir: string, args: readonly string[]): Promise<string> {
  return bounded(["git", "-C", dir, ...args], dir, GIT_LIMIT)
}

async function gitOr(dir: string, args: readonly string[]): Promise<string | null> {
  return git(dir, args).then(
    (out) => out.trim(),
    () => null,
  )
}

/**
 * The Desk's clone of the served repository, as the forge has it now: made
 * on first use from the served repository's objects, its remote pointed
 * where the served one's is, its committer named as the served one names
 * it, then fetched with `--prune`. It keeps no branch of its own between
 * actions and has no branch checked out, so core's writes there update
 * refs only, and what an earlier attempt left never counts.
 */
export async function prepareClone(at: Acting, remote: string, base: string): Promise<string> {
  const clone = cloneDir(at.state, at.name)
  if (!existsSync(join(clone, ".git"))) {
    mkdirSync(dirname(clone), { recursive: true })
    rmSync(clone, { recursive: true, force: true })
    await bounded(["git", "clone", "--quiet", "--no-checkout", "--origin", remote, "--end-of-options", at.served, clone], dirname(clone), GIT_LIMIT)
  }
  // As configured, before `insteadOf` rewrites it, so the forge is named by the URL the served repository names.
  const url = await git(at.served, ["config", "--get", `remote.${remote}.url`])
  await git(clone, ["remote", "set-url", "--end-of-options", remote, url.trim()])
  const pushUrl = await gitOr(at.served, ["config", "--get", `remote.${remote}.pushurl`])
  if (pushUrl) await git(clone, ["remote", "set-url", "--push", "--end-of-options", remote, pushUrl])
  else await gitOr(clone, ["config", "--unset", `remote.${remote}.pushurl`])
  // The remote is reached as the served repository reaches it: its own URL rewrites come too.
  const rewrite = /^url\..*\.(insteadof|pushinsteadof)$/
  for (const key of new Set(((await gitOr(clone, ["config", "--local", "--name-only", "--get-regexp", rewrite.source])) ?? "").split("\n").filter(Boolean)))
    await git(clone, ["config", "--local", "--unset-all", key])
  for (const entry of ((await gitOr(at.served, ["config", "--local", "--null", "--get-regexp", rewrite.source])) ?? "").split("\0").filter(Boolean)) {
    const nl = entry.indexOf("\n")
    if (nl > 0) await git(clone, ["config", "--local", "--add", entry.slice(0, nl), entry.slice(nl + 1)])
  }
  for (const key of ["user.name", "user.email"]) {
    const value = await gitOr(at.served, ["config", "--get", key])
    if (value) await git(clone, ["config", key, value])
  }
  await git(clone, ["config", "atelier.base", base])
  await git(clone, ["fetch", "--quiet", "--prune", "--end-of-options", remote])
  await gitOr(clone, ["symbolic-ref", "--delete", `refs/remotes/${remote}/HEAD`])
  const baseTip = await gitOr(clone, ["rev-parse", "--verify", "--quiet", "--end-of-options", `refs/remotes/${remote}/${base}`])
  if (!baseTip) throw new Error(`${remote} has no ${base}, so the Desk cannot read the base there`)
  await git(clone, ["update-ref", "--no-deref", "HEAD", baseTip])
  const locals = (await git(clone, ["for-each-ref", "--format=%(refname)", "refs/heads/"])).split("\n").filter(Boolean)
  for (const ref of locals) await git(clone, ["update-ref", "-d", ref])
  return clone
}

/** Gives the clone a local branch `branch` at the forge's tip, when the forge has it; returns that tip. */
async function trackForge(clone: string, remote: string, branch: string): Promise<string | null> {
  const tip = await gitOr(clone, ["rev-parse", "--verify", "--quiet", "--end-of-options", `refs/remotes/${remote}/${branch}`])
  if (tip) await git(clone, ["update-ref", `refs/heads/${branch}`, tip])
  return tip
}

async function run<A>(effect: Effect.Effect<A, unknown>): Promise<{ ok: true; value: A } | { ok: false; error: unknown }> {
  const r = await Effect.runPromise(Effect.result(effect))
  return r._tag === "Success" ? { ok: true, value: r.success } : { ok: false, error: r.failure }
}

/** Core's refusal, or a write refused because the branch moved, as an answer; anything else is thrown. */
function answerFor(error: unknown): ActionAnswer {
  if (error instanceof Refused) return refused(`${error.message}`, null, error.conditions)
  if (error instanceof WriteRefused) return refused(`Nothing changed: ${error.message}`, error.reason === "moved" ? "Read the page again and repeat it." : null)
  throw error instanceof Error ? error : new Error(String(error))
}

/** The paths a commit changed from `before`. */
async function changedPaths(clone: string, before: string | null, commit: string): Promise<string[]> {
  const args = before ? ["diff", "--name-only", "--no-renames", before, commit] : ["show", "--name-only", "--format=", commit]
  return (await git(clone, args)).split("\n").filter(Boolean).sort()
}

const unpublished = (at: Acting) =>
  at.writes
    ? null
    : refused(
        "This Desk has no forge writes, so it cannot publish a record change to the forge. Nothing changed.",
        "Run the command in a checkout of the repository.",
      )

/**
 * Stops mission `id` with `reason`: a proposed plan on its own branch, an
 * agreed mission on a backlog branch (`backlog/drop-<id>`), each with core's
 * `drop`, written in the Desk's clone, pushed without force and, for a
 * plan, its pull request closed. Landing an agreed mission's backlog branch
 * is delivery's. Refused, changing nothing, when the reason is not one
 * line, the mission is not found or already stopped, the repository names
 * no forge remote, the plan's branch is not on the forge as last fetched,
 * or what the page showed (proposed or agreed) no longer holds on the forge.
 */
export async function stop(at: Acting, id: string, reason: string): Promise<ActionAnswer> {
  if (!oneLine(reason)) return refused("A stop needs your reason, on one line. Nothing changed.")
  const m = at.session.work.mission(id)
  if (!m || at.session.work.item(id)) return refused(`No mission ${id} is found on the base or on a branch. Nothing changed.`)
  // A plan dropped on its own branch may still have its pull request open: a stop that stopped part way, or one made in a checkout. This stop finishes it.
  if (m.dir.mission.status === "dropped" && !m.located.base && at.remote && at.writes) return finish(at, id, reason, at.remote)
  if (m.dir.mission.status === "dropped") return refused(`Mission ${id} is stopped already. Nothing changed.`)
  if (m.dir.mission.status === "done") return refused(`Mission ${id} is done, and a finished mission is not stopped. Nothing changed.`)
  const remote = at.remote
  if (!remote)
    return refused(
      `This repository names no forge remote, so the Desk cannot publish a stop of ${id}. Nothing changed.`,
      `In a checkout of the repository: atelier drop ${id} --reason "<why>", then commit and push it.`,
    )
  const blocked = unpublished(at)
  if (blocked) return blocked
  const proposed = unagreed(m)
  const config = at.session.view.config
  const own = recordBranch(config, id)
  if (proposed && !(await gitOr(at.served, ["rev-parse", "--verify", "--quiet", "--end-of-options", `refs/remotes/${remote}/${own}`])))
    return refused(`The plan's branch ${own} is not on ${remote} as this Desk last fetched it, so it cannot publish a stop of it. Nothing changed.`, "Try again after the next fetch, or once its planner has pushed it.")
  const clone = await prepareClone(at, remote, config.baseBranch)
  const target = proposed ? own : `${config.branchPrefix}backlog/drop-${id}`
  await trackForge(clone, remote, target)
  await at.beforeWrite?.(clone)
  const opened = await run(openSession(clone, HUMAN))
  if (!opened.ok) return answerFor(opened.error)
  const s = opened.value
  const there = s.work.mission(id)
  if (!there) return refused(`Mission ${id} is not on ${remote} as it is now. Nothing changed.`, "Read the page again.")
  if (unagreed(there) !== proposed)
    return refused(
      proposed
        ? `Mission ${id} merged since this Desk last fetched, so it is agreed now and its stop goes on a backlog branch that merges. Nothing changed.`
        : `Mission ${id} reads as proposed on ${remote}, not agreed as this Desk last read it. Nothing changed.`,
      "Read the page again and stop it from there.",
    )
  const dropped = await run(drop(s, id, reason))
  if (!dropped.ok) return answerFor(dropped.error)
  return publish(at, clone, remote, dropped.value, proposed ? stopComment(at, reason) : null)
}

const stopComment = (at: Acting, reason: string) => `Stopped from the Desk by ${at.caller}: ${reason.trim()}`

/**
 * Finishes the stop of plan `id`, which the served repository reads as
 * dropped on its own branch: as the forge has it now, the drop must be on
 * that branch and the plan not on the base, and then its open pull request
 * is closed with this stop's caller and reason. Refused, changing nothing,
 * when the forge does not hold the drop, the plan merged, or the branch has
 * no open pull request, since then nothing is left to do.
 */
async function finish(at: Acting, id: string, reason: string, remote: string): Promise<ActionAnswer> {
  const config = at.session.view.config
  const own = recordBranch(config, id)
  const clone = await prepareClone(at, remote, config.baseBranch)
  const opened = await run(openSession(clone, HUMAN))
  if (!opened.ok) return answerFor(opened.error)
  const there = opened.value.work.mission(id)
  if (!there || there.located.base || there.dir.mission.status !== "dropped" || !(await trackForge(clone, remote, own)))
    return refused(`Mission ${id} is not dropped on ${own} as ${remote} has it now, so there is no stop to finish. Nothing changed.`, "Read the page again.")
  let number: number | null
  try {
    number = await at.writes!.closePullRequest(clone, config, own, stopComment(at, reason))
  } catch (e) {
    return refused(`Mission ${id} is dropped on ${own}, but its pull request was not closed: ${messageOf(e)}. Nothing changed.`, closeCommand(own, stopComment(at, reason)))
  }
  if (number === null) return refused(`Mission ${id} is stopped already: it is dropped on ${own}, which has no open pull request. Nothing changed.`)
  return { result: "done", text: `Mission ${id} was dropped on ${own} already.\nClosed its pull request #${number}. The plan is stopped.\n`, paths: [], commit: null }
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** `text` as one literal POSIX shell argument. */
const shellWord = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`

/** The shell command that closes `branch`'s pull request with `comment`, from a checkout. */
export const ghCloseCommand = (branch: string, comment: string) => `gh pr close ${shellWord(branch)} --comment ${shellWord(comment)}`

/** What finishes a stop whose pull request is still open. */
const closeCommand = (branch: string, comment: string) => `In a checkout of the repository: ${ghCloseCommand(branch, comment)}. Or send the stop again.`

/** Whether `commit`, a plan's tip as the clone read it, is on the forge's base now: the plan merged since. */
async function mergedSince(clone: string, remote: string, base: string, commit: string): Promise<boolean> {
  if ((await gitOr(clone, ["fetch", "--quiet", "--end-of-options", remote, `+refs/heads/${base}:refs/remotes/${remote}/${base}`])) === null) return false
  return (await gitOr(clone, ["merge-base", "--is-ancestor", "--end-of-options", commit, `refs/remotes/${remote}/${base}`])) !== null
}

/**
 * Records the human's go-ahead for proposed plan `id` as its branch holds it
 * at `commit`, the commit the page showed them, with core's `recordGoAhead`
 * under the configured caller, then pushes it. Refused, changing nothing,
 * when the words are not one line, `commit` is not a full commit ID, the
 * mission is not a proposed plan, the configured caller reviewed the plan,
 * or the plan's branch on the forge is no longer at `commit`.
 */
export async function authorize(at: Acting, id: string, commit: string, direction: string): Promise<ActionAnswer> {
  if (!oneLine(direction)) return refused("A go-ahead needs your words, on one line. Nothing changed.")
  if (!/^[0-9a-f]{40}$/.test(commit)) return refused(`\`${commit}\` is not the full ID of the plan commit you read. Nothing changed.`)
  const m = at.session.work.mission(id)
  if (!m || at.session.work.item(id)) return refused(`No plan ${id} is found on the base or on a branch. Nothing changed.`)
  if (!unagreed(m) || m.dir.mission.status === "dropped")
    return refused(`Mission ${id} is not a proposed plan, so the Desk records no go-ahead for it. Nothing changed.`, m.dir.mission.status === "open" ? "A change to an agreed plan is an amendment, authorized with atelier authorize --branch in a checkout." : null)
  const remote = at.remote
  if (!remote) return refused(`This repository names no forge remote, so the Desk cannot publish a go-ahead for ${id}. Nothing changed.`, `In a checkout of the repository: atelier authorize ${id} --from <you> --direction "<words>".`)
  const blocked = unpublished(at)
  if (blocked) return blocked
  const config = at.session.view.config
  const own = recordBranch(config, id)
  const clone = await prepareClone(at, remote, config.baseBranch)
  const tip = await trackForge(clone, remote, own)
  if (tip !== commit)
    return refused(
      tip
        ? `The plan on ${own} moved since you read it: ${remote} has it at ${tip.slice(0, 12)}, not ${commit.slice(0, 12)}. A go-ahead covers the plan you read, so nothing changed.`
        : `The plan's branch ${own} is not on ${remote}. Nothing changed.`,
      "Read the plan again, then give the go-ahead for it as it stands.",
    )
  await at.beforeWrite?.(clone)
  const opened = await run(openSession(clone, HUMAN))
  if (!opened.ok) return answerFor(opened.error)
  const s = opened.value
  const there = s.work.mission(id)
  if (!there || !unagreed(there)) return refused(`Mission ${id} merged since this Desk last fetched, so it is no longer a proposed plan. Nothing changed.`, "Read the page again.")
  // Core acts as `human` and checks that identity; the configured caller is this Desk's to check, on the plan the go-ahead covers.
  const fresh = reviewedBy(at.caller, id, there)
  if (fresh) return fresh
  const recorded = await run(recordGoAhead(s, { mission: id, from: at.caller, direction }))
  if (!recorded.ok) return answerFor(recorded.error)
  const answer = await publish(at, clone, remote, recorded.value, null)
  if (answer.result !== "done") return answer
  // What is still owed, from the plan's standing as the pushed branch holds it.
  const after = await run(openSession(clone, HUMAN).pipe(Effect.flatMap((x) => authorizePlan(x, id))))
  const owed = after.ok ? after.value.conditions.map((c) => `- ${c.message}`) : []
  return { ...answer, text: answer.text + (owed.length ? `Still owed before it can merge:\n${owed.join("\n")}\n` : "Nothing else is owed: the plan is authorized.\n") }
}

/** Where the Desk answers `item`: a started item's own branch while it has not merged, else `backlog/answer-<id>`. */
export function answerBranch(config: { readonly branchPrefix: string }, item: { readonly dir: { readonly item: { readonly id: string; readonly status: Parameters<typeof isStarted>[0] } }; readonly located: { readonly branch?: { readonly merged: boolean } | undefined } }): { branch: string; own: boolean } {
  const id = item.dir.item.id
  const own = isStarted(item.dir.item.status) && item.located.branch !== undefined && !item.located.branch.merged
  return own ? { branch: config.branchPrefix + id, own } : { branch: `${config.branchPrefix}backlog/answer-${id}`, own }
}

/**
 * Records the human's answer to item `id`, which waits on them, with core's
 * `answerQuestion` under the configured caller, then pushes the branch it
 * wrote: a started item's own branch, whose copy is the one that lands and
 * may be the only one that asks, or else `backlog/answer-<id>` for delivery
 * to land, each as the forge has it. Refused, changing nothing, when the words are not one
 * line, the item is not found, finished or not labelled `needs-human` as
 * this Desk read it or as the forge has it now, or the repository names no
 * forge remote.
 */
export async function answer(at: Acting, id: string, words: string): Promise<ActionAnswer> {
  if (!oneLine(words)) return refused("An answer needs your words, on one line. Nothing changed.")
  const i = at.session.work.item(id)
  if (!i) return refused(`No item ${id} is found on the base or on a branch. Nothing changed.`)
  if (!waitsOnHuman(i.dir.item)) return refused(`${id} does not wait on you: it is ${i.dir.item.status.replace("_", " ")} and ${i.dir.item.labels.includes("needs-human") ? "finished" : "not labelled needs-human"}. Nothing changed.`)
  const remote = at.remote
  if (!remote) return refused(`This repository names no forge remote, so the Desk cannot publish an answer to ${id}. Nothing changed.`, "Answer it in the thread that asked, or record it in a checkout of the repository.")
  const blocked = unpublished(at)
  if (blocked) return blocked
  const config = at.session.view.config
  const { branch: target, own } = answerBranch(config, i)
  if (own && !(await gitOr(at.served, ["rev-parse", "--verify", "--quiet", "--end-of-options", `refs/remotes/${remote}/${target}`])))
    return refused(`${id}'s branch ${target}, where its question is, is not on ${remote} as this Desk last fetched it. Nothing changed.`, "Try again once its implementer has pushed it.")
  const clone = await prepareClone(at, remote, config.baseBranch)
  await trackForge(clone, remote, target)
  await at.beforeWrite?.(clone)
  const opened = await run(openSession(clone, HUMAN))
  if (!opened.ok) return answerFor(opened.error)
  // Where the answer belongs, as the forge has the item now: an item started or merged since this Desk last fetched answers elsewhere.
  const fresh = opened.value.work.item(id)
  const now = fresh ? answerBranch(config, fresh).branch : null
  if (now !== target)
    return refused(
      now
        ? `${id} changed on ${remote} since this Desk last fetched: its question is now answered on ${now}, not ${target}. Nothing changed.`
        : `${id} is not on ${remote} as it is now. Nothing changed.`,
      "Read the page again and repeat it.",
    )
  // Core checks the item again as the forge has it: answered there already, finished or no longer waiting is its refusal.
  const recorded = await run(answerQuestion(opened.value, id, words, { from: at.caller, onto: target }))
  if (!recorded.ok) return answerFor(recorded.error)
  return publish(at, clone, remote, recorded.value, null)
}

/** A refusal when `caller` reviewed mission `m`'s plan, which a go-ahead it records would then cover. */
function reviewedBy(caller: string, id: string, m: { readonly dir: { readonly reviews: readonly { readonly review: { readonly reviewers: readonly string[] } }[] } }): ActionAnswer | null {
  if (!m.dir.reviews.some((r) => r.review.reviewers.includes(caller))) return null
  return refused(`${caller} reviewed ${id}'s plan, so this Desk, acting as ${caller}, cannot also record the go-ahead for it. Nothing changed.`)
}

/**
 * Pushes the branch core wrote, leased on the tip it was written on, then,
 * when `close` gives the comment, closes its pull request, and says what
 * happened. A push that loses its lease or is refused publishes nothing and
 * is thrown. A plan found merged meanwhile, by a lost lease or by having no
 * open pull request, is thrown too, naming where its drop is.
 */
async function publish(at: Acting, clone: string, remote: string, done: Done, close: string | null): Promise<ActionAnswer> {
  const written = done.written
  if (!written) return { result: "done", text: `${done.said}\n`, paths: [], commit: null }
  const writes = at.writes!
  const base = at.session.view.config.baseBranch
  const paths = await changedPaths(clone, written.before, written.commit)
  const merged = async () => close !== null && written.before !== null && (await mergedSince(clone, remote, base, written.before))
  try {
    await writes.push(clone, remote, written.branch, written.before, written.commit)
  } catch (e) {
    if (await merged())
      throw new Error(`${done.action} of ${done.id} was not pushed: the plan merged on ${remote} since the Desk read it, so it is agreed now and nothing is published. Read the page again and stop it from there.`)
    throw new Error(`${done.action} of ${done.id} is committed in the Desk's clone and was not pushed, so nothing is published: ${messageOf(e)}. Read the page again and repeat it once it shows what ${written.branch} holds now.`)
  }
  let said = `Pushed ${written.branch} to ${remote}.`
  if (close !== null) {
    let number: number | null
    try {
      number = await writes.closePullRequest(clone, at.session.view.config, written.branch, close)
    } catch (e) {
      const text = `${done.said.split("\n")[0]}\nPushed ${written.branch} to ${remote}, but its pull request was not closed: ${messageOf(e)}. The stop is published once it is closed. ${closeCommand(written.branch, close)}\n`
      return { result: "done", text, paths, commit: written.commit }
    }
    if (number === null && (await merged()))
      throw new Error(
        `The drop of ${done.id} is pushed to ${written.branch}, but the plan merged on ${remote} before it got there, so ${done.id} is agreed now and the drop is a stop waiting on ${written.branch} to merge. Read the page again.`,
      )
    said = number === null ? `Pushed ${written.branch} to ${remote}. It has no open pull request. The plan is stopped.` : `Pushed ${written.branch} to ${remote} and closed its pull request #${number}. The plan is stopped.`
  }
  return { result: "done", text: `${done.said.split("\n")[0]}\n${said}\n`, paths, commit: written.commit }
}
