import { CircleCheck, MessageSquareReply, MessagesSquare, OctagonX, ThumbsUp, TriangleAlert } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import type { ActionResponse } from "../api/ActionResponse";
import type { MissionPage } from "../api/MissionPage";
import type { SessionResponse } from "../api/SessionResponse";
import { action, answerRequest, authorizeRequest, sessionRequest, startSession, stopRequest, succeeded, type Sent } from "../lib/actions";
import { goAheadView, offersGoAhead, planStanding, type GoAheadForm, type GoAheadPage } from "../lib/goAhead";
import { reloadAll } from "../lib/api";
import { proposalWords } from "../lib/plan";
import { shortCommit } from "../lib/words";
import { ThreadTitle } from "./Agents";

/** A refusal as the server gave it: its text, the rules it names and its next step. */
function Refusal({ title, text, rules = [], next = null }: { title: string; text: string; rules?: string[]; next?: string | null }) {
  return (
    <div className="action-result bad" role="alert" data-testid="refusal">
      <TriangleAlert size={15} aria-hidden />
      <div className="grow">
        <b>{title}</b>
        <p className="action-text">{text}</p>
        {rules.length > 0 ? (
          <ul className="action-rules">
            {rules.map((rule, at) => (
              <li key={at}>{rule}</li>
            ))}
          </ul>
        ) : null}
        {next ? (
          <p className="action-next">
            <span className="muted">Next: </span>
            {next}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Failed({ error }: { error: string }) {
  return (
    <div className="action-result bad" role="alert" data-testid="failure">
      <TriangleAlert size={15} aria-hidden />
      <p className="grow">It did not run. {error}</p>
    </div>
  );
}

/** What an action answered: done, refused, or no answer at all. */
function ActionOutcome({ sent, refusedTitle, done }: { sent: Sent<ActionResponse>; refusedTitle: string; done: (text: string, commit: string | null) => ReactNode }) {
  if (sent.state === "failed") return <Failed error={sent.error} />;
  if (sent.state !== "answered") return null;
  const r = sent.response;
  if (r.result === "refused") return <Refusal title={refusedTitle} text={r.text} rules={r.rules} next={r.next} />;
  return (
    <div className="action-result ok" role="status" data-testid="done">
      <CircleCheck size={15} aria-hidden />
      <div className="grow">{done(r.text, r.commit)}</div>
    </div>
  );
}

/** Asks once before an action runs. */
function Confirm({ label, children, yes, onYes, onNo }: { label: string; children: ReactNode; yes: string; onYes: () => void; onNo: () => void }) {
  return (
    <div className="confirm" role="group" aria-label={label}>
      <p>{children}</p>
      <div className="row">
        <button type="button" className="btn primary" autoFocus onClick={onYes}>
          {yes}
        </button>
        <button type="button" className="btn ghost" onClick={onNo}>
          Not yet
        </button>
      </div>
    </div>
  );
}

/**
 * Stop a mission. A proposed plan is stopped here: the Desk writes the
 * drop with their reason, commits it, pushes the plan's branch and closes its
 * pull request, and every page is read again. An open mission's stop is
 * published by a record-only branch that merges: where the server can
 * publish it (`can_stop`, the TypeScript service) the Desk writes the drop on
 * that branch and pushes it, and otherwise the page gives the commands; a
 * stop someone has written shows as pending until that branch merges.
 */
export function StopControl({ repo, page }: { repo: string; page: MissionPage }) {
  const [sent, setSent] = useState<Sent<ActionResponse>>({ state: "idle" });
  const [reason, setReason] = useState("");
  const id = useId();
  const m = page.mission;
  const stopped = sent.state === "answered" && sent.response.result === "done";
  if (m.state === "stop_pending") {
    return (
      <div className="go-note" data-testid="stop">
        <p>
          <b>A stop is written and not published yet.</b>{" "}
          {page.stop_on
            ? `It is on ${page.stop_on}, and counts once that branch merges.`
            : `It counts once the drop is on the forge's copy of ${m.branch ?? "its branch"} and ${page.pull_request ? `pull request #${page.pull_request.number}` : "its pull request"} is closed.`}
        </p>
        {/* A stop sent from here that was pushed and not closed says why, and what finishes it. */}
        <ActionOutcome
          sent={sent}
          refusedTitle="The stop was refused."
          done={(text, commit) => (
            <>
              <b>Your stop is written{commit ? ` as ${shortCommit(commit)}` : ""} and not finished.</b>
              <p className="action-text">{text}</p>
            </>
          )}
        />
      </div>
    );
  }
  const form = { sent, setSent, reason, setReason, id };
  if (m.state === "open" && page.can_stop) return <StopForm repo={repo} page={page} agreed form={form} />;
  if (m.state === "open") {
    return (
      <details className="stop-how" data-testid="stop">
        <summary>How to stop this mission</summary>
        <p className="muted">It is agreed, so its stop reaches the base by a branch that merges. The Desk does not make that branch yet; in a checkout of {repo}, run:</p>
        <pre className="commands">{page.stop_commands.join("\n")}</pre>
        <p className="muted">From the push of that branch this page shows the stop as pending, and once it merges, as stopped.</p>
      </details>
    );
  }
  if (m.state !== "proposed" && !stopped) return null;
  // A stop just sent keeps its answer here: the page read again after it is pending.
  return <StopForm repo={repo} page={page} agreed={false} form={form} />;
}

interface StopState {
  sent: Sent<ActionResponse>;
  setSent: (s: Sent<ActionResponse>) => void;
  reason: string;
  setReason: (r: string) => void;
  id: string;
}

/** The stop's form: a proposed plan's on its branch, or an agreed mission's on a backlog branch that merges. */
function StopForm({ repo, page, agreed, form }: { repo: string; page: MissionPage; agreed: boolean; form: StopState }) {
  const { sent, setSent, reason, setReason, id } = form;
  const m = page.mission;
  const stopped = sent.state === "answered" && sent.response.result === "done";
  const send = async () => {
    setSent({ state: "sending" });
    const result = await action(stopRequest(repo, m.id, reason.trim()));
    if (succeeded(result)) await reloadAll();
    setSent(result);
  };
  const sending = sent.state === "sending";
  return (
    <div className="go-note" data-testid="stop">
      {!stopped && agreed ? (
        <p>
          <b>This mission is agreed.</b> Stop it if it should not go on: the Desk drops it on a backlog branch and pushes that branch, and the stop counts once the branch merges.
        </p>
      ) : null}
      {!stopped && !agreed ? (
        <p>
          <b>This plan is proposed.</b> {proposalWords(page)} Stop it if it should not go ahead.
          {!page.can_stop ? " The Desk cannot publish a stop in this repository, so stop it from its planner's checkout with atelier drop." : null}
        </p>
      ) : null}
      {page.can_stop && (sent.state === "idle" || sent.state === "failed" || (sent.state === "answered" && !stopped)) ? (
        <div className="row action-bar">
          <button type="button" className="btn" onClick={() => setSent({ state: "confirming" })}>
            <OctagonX size={14} aria-hidden /> {agreed ? "Stop this mission" : "Stop this plan"}
          </button>
        </div>
      ) : null}
      {sent.state === "confirming" || sending ? (
        <form
          className="answer-form"
          aria-label={agreed ? "Stop this mission" : "Stop this plan"}
          onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim() !== "" && !sending) void send();
          }}
        >
          <label htmlFor={`${id}-reason`}>Why, in one line. It is written into the mission's Result.</label>
          <input id={`${id}-reason`} className="field" type="text" autoFocus value={reason} disabled={sending} onChange={(event) => setReason(event.target.value)} />
          <p className="muted">
            {agreed
              ? "The Desk drops the mission on a backlog branch and pushes it. Once that branch merges, none of its items can start or merge."
              : "The Desk drops the mission on its branch, pushes it and closes its pull request. Its planner and reviewers are refused from then on."}
          </p>
          <div className="row">
            <button type="submit" className="btn primary" disabled={reason.trim() === "" || sending}>
              {sending ? "Stopping…" : "Yes, stop it"}
            </button>
            <button type="button" className="btn ghost" disabled={sending} onClick={() => setSent({ state: "idle" })}>
              Not yet
            </button>
          </div>
        </form>
      ) : null}
      <ActionOutcome
        sent={sent}
        refusedTitle="The stop was refused."
        done={(text, commit) => (
          <>
            <b>
              {agreed ? "Your stop is written" : "You stopped this plan"}
              {commit ? `, committed as ${shortCommit(commit)}` : ""}.
            </b>
            <p className="action-text">{text}</p>
          </>
        )}
      />
    </div>
  );
}

/**
 * The human's go-ahead for a proposed plan. Where it stands and what the plan
 * still owes are the plan's served standing (`proposalWords` above and the
 * plan's review on the page); this offers the go-ahead where the service can
 * record one (`can_authorize`) and the merge waits on it. The go-ahead covers
 * the plan commit the page read (`head`); the server refuses it if the plan
 * moved since. A page from the Rust service serves neither, and shows nothing
 * here.
 */
export function GoAheadControl({ repo, page }: { repo: string; page: GoAheadPage }) {
  const [form, setForm] = useState<GoAheadForm>({ state: "idle" });
  const [words, setWords] = useState("");
  const id = useId();
  const s = planStanding(page);
  if (!s) return null;
  const view = goAheadView(form, s.head, offersGoAhead(page, s));
  const sending = form.state === "sending" && view.open;
  // The words go with the commit the form was opened for, never a newer one the page read since.
  const send = async (commit: string) => {
    setForm({ state: "sending", for: commit });
    const result = await action(authorizeRequest(repo, page.mission.id, commit, words.trim()));
    if (succeeded(result)) await reloadAll();
    if (result.state === "answered") setForm({ state: "answered", for: commit, response: result.response });
    else if (result.state === "failed") setForm({ state: "failed", for: commit, error: result.error });
  };
  const sent: Sent<ActionResponse> = !view.result ? { state: "idle" } : form.state === "answered" ? { state: "answered", response: form.response } : form.state === "failed" ? { state: "failed", error: form.error } : { state: "idle" };
  if (!view.offer && !view.open && !view.moved && !view.result) return null;
  return (
    <div className="go-note" data-testid="go-ahead">
      {view.moved ? (
        <p className="action-result bad" role="alert" data-testid="plan-moved">
          The plan changed while you were writing, so nothing was sent. Read it again before you give the go-ahead.
        </p>
      ) : null}
      {view.offer ? (
        <div className="row action-bar">
          <button type="button" className="btn" onClick={() => setForm({ state: "confirming", for: s.head })}>
            <ThumbsUp size={14} aria-hidden /> Give the go-ahead
          </button>
        </div>
      ) : null}
      {view.open && (form.state === "confirming" || form.state === "sending") ? (
        <form
          className="answer-form"
          aria-label="Give the go-ahead"
          onSubmit={(event) => {
            event.preventDefault();
            if (words.trim() !== "" && !sending) void send(form.for);
          }}
        >
          <label htmlFor={`${id}-words`}>Your direction, in one line. It is written into the plan with your name.</label>
          <input id={`${id}-words`} className="field" type="text" autoFocus value={words} disabled={sending} onChange={(event) => setWords(event.target.value)} />
          <p className="muted">It covers the plan as this page shows it, at {shortCommit(form.for)}. A later change to its Why, Outcome, Success criteria, Scope or Authority needs another.</p>
          <div className="row">
            <button type="submit" className="btn primary" disabled={words.trim() === "" || sending}>
              {sending ? "Recording…" : "Yes, go ahead"}
            </button>
            <button type="button" className="btn ghost" disabled={sending} onClick={() => setForm({ state: "idle" })}>
              Not yet
            </button>
          </div>
        </form>
      ) : null}
      <ActionOutcome
        sent={sent}
        refusedTitle="The go-ahead was refused."
        done={(text, commit) => (
          <>
            <b>Your go-ahead is recorded{commit ? ` as ${shortCommit(commit)}` : ""}.</b>
            <p className="action-text">{text}</p>
          </>
        )}
      />
    </div>
  );
}

/**
 * The human's answer to an item labelled needs-human. Where the service can
 * record one (`can_answer`, the TypeScript service only), the Desk writes it
 * into the item's Decisions with the human's name, removes the label on a
 * backlog branch and pushes that branch; the item stops waiting on them once
 * it merges. A page from the Rust service serves no `can_answer`, and shows
 * nothing here.
 */
export function AnswerControl({ repo, item, canAnswer }: { repo: string; item: string; canAnswer: boolean }) {
  const [sent, setSent] = useState<Sent<ActionResponse>>({ state: "idle" });
  const [words, setWords] = useState("");
  const id = useId();
  const answered = sent.state === "answered" && sent.response.result === "done";
  if (!canAnswer && sent.state === "idle") return null;
  const sending = sent.state === "sending";
  const send = async () => {
    setSent({ state: "sending" });
    const result = await action(answerRequest(repo, item, words.trim()));
    if (succeeded(result)) await reloadAll();
    setSent(result);
  };
  return (
    <div className="go-note" data-testid="answer">
      {!answered && canAnswer && (sent.state === "idle" || sent.state === "failed" || sent.state === "answered") ? (
        <div className="row action-bar">
          <button type="button" className="btn" onClick={() => setSent({ state: "confirming" })}>
            <MessageSquareReply size={14} aria-hidden /> Answer this question
          </button>
        </div>
      ) : null}
      {sent.state === "confirming" || sending ? (
        <form
          className="answer-form"
          aria-label="Answer this question"
          onSubmit={(event) => {
            event.preventDefault();
            if (words.trim() !== "" && !sending) void send();
          }}
        >
          <label htmlFor={`${id}-words`}>Your answer, in one line. It is written into the item's Decisions with your name.</label>
          <input id={`${id}-words`} className="field" type="text" autoFocus value={words} disabled={sending} onChange={(event) => setWords(event.target.value)} />
          <p className="muted">The Desk removes the needs-human label on a backlog branch and pushes it. The item stops waiting on you once that branch merges.</p>
          <div className="row">
            <button type="submit" className="btn primary" disabled={words.trim() === "" || sending}>
              {sending ? "Recording…" : "Yes, record it"}
            </button>
            <button type="button" className="btn ghost" disabled={sending} onClick={() => setSent({ state: "idle" })}>
              Not yet
            </button>
          </div>
        </form>
      ) : null}
      <ActionOutcome
        sent={sent}
        refusedTitle="The answer was refused."
        done={(text, commit) => (
          <>
            <b>Your answer is recorded{commit ? ` as ${shortCommit(commit)}` : ""}.</b>
            <p className="action-text">{text}</p>
          </>
        )}
      />
    </div>
  );
}

/** Starts a planning session for a mission as a new T3 Code thread, then links to it. */
export function PlanningSession({ repo, mission }: { repo: string; mission: string }) {
  const [sent, setSent] = useState<Sent<SessionResponse>>({ state: "idle" });
  const start = async () => {
    setSent({ state: "sending" });
    setSent(await startSession(sessionRequest(repo, mission)));
  };
  const response = sent.state === "answered" ? sent.response : null;
  return (
    <div className="session" data-testid="session">
      {sent.state === "idle" || sent.state === "failed" || response?.result === "refused" ? (
        <button type="button" className="btn" onClick={() => setSent({ state: "confirming" })}>
          <MessagesSquare size={14} aria-hidden /> Start a planning session
        </button>
      ) : null}
      {sent.state === "confirming" ? (
        <Confirm label="Confirm starting a planning session" yes="Yes, start it" onYes={() => void start()} onNo={() => setSent({ state: "idle" })}>
          Start a new thread in T3 Code to plan this mission with you? It changes no record.
        </Confirm>
      ) : null}
      {sent.state === "sending" ? (
        <p className="muted" role="status">
          Starting a thread in T3 Code…
        </p>
      ) : null}
      {sent.state === "failed" ? <Failed error={sent.error} /> : null}
      {response?.result === "refused" ? <Refusal title="T3 Code did not start a session." text={response.text} /> : null}
      {response?.result === "started" ? (
        <div className="action-result ok" role="status" data-testid="started">
          <CircleCheck size={15} aria-hidden />
          <div className="grow">
            <b>A planning session started in T3 Code.</b>{" "}
            {response.link ? (
              <ThreadTitle thread={{ id: response.thread_id, title: "Open the thread", link: response.link }} />
            ) : (
              <span>T3 Code gave no address for it; find the thread named for this mission in T3 Code.</span>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
