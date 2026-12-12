import { CircleCheck, MessageSquareWarning, RotateCcw } from "lucide-react";
import type { FindingRow } from "../api/FindingRow";
import type { ServedPlanStanding as PlanStanding } from "../served";
import type { Review } from "../api/Review";
import { findingFates, type Fate } from "../lib/findings";
import { goAheadWords, otherRequirements, standingCounts, standingWords } from "../lib/plan";
import { dateTime, plural, recommendationWords, shortCommit, verdictWords } from "../lib/words";
import { Identity } from "./Agents";
import { Markdown } from "./ui";

/** Findings, each with what became of it, given the fates of every finding of the same reviews. */
export function Findings({ findings, fates }: { findings: FindingRow[]; fates: Map<string, Fate> }) {
  return (
    <ul className="findings">
      {findings.map((f) => {
        const state = fates.get(f.name) ?? { words: recommendationWords[f.recommendation], tone: "" };
        return (
          <li key={f.name}>
            <details>
              <summary>
                <span className={`glyph ${f.discharged_in || f.answer?.kind === "fixed" ? "ok" : f.recommendation === "fix_now" && !f.answer ? "bad" : "review"}`}>
                  <MessageSquareWarning size={14} aria-hidden />
                </span>
                <span className="grow">
                  <span className="f-title">{f.title}</span>
                  <span className="sub">
                    <span className="mono">{f.name}</span> · {recommendationWords[f.recommendation]}
                    {f.was && f.was !== f.recommendation ? ` (was ${recommendationWords[f.was] ?? f.was})` : ""}
                  </span>
                </span>
                <span className={`tag ${state.tone}`}>{state.words}</span>
              </summary>
              {f.text ? <Markdown text={f.text} small /> : <p className="muted">The finding has no text beyond its title.</p>}
            </details>
          </li>
        );
      })}
    </ul>
  );
}

function Paths({ paths }: { paths: string[] }) {
  return paths.map((path, i) => <span key={path}>{i > 0 ? ", " : ""}<span className="mono">{path}</span></span>);
}

function ChangedSince({ review, plan }: { review: Review; plan?: boolean }) {
  const { changed_since: paths, comparison_error: error, comparison_conflicts: conflicts } = review;
  if (error) return <p className="sub">Branch changes since approval are unavailable: {error}</p>;
  if (paths === null) return plan ? <p className="sub">Whether the plan changed since cannot be told: this clone lacks the commit reviewed.</p> : null;
  if (!paths.length && !conflicts?.length) return <p className="sub">{plan ? "Nothing in the plan changed since." : "No branch changes since approval."}</p>;
  return (
    <div className="sub changed">
      {paths.length > 0 ? <div>{plan ? "Changed since" : "Branch changes since approval"}: <Paths paths={paths} /></div> : null}
      {conflicts?.length ? <div>Conflicts with the base: <Paths paths={conflicts} /></div> : null}
    </div>
  );
}

/** Whether a plan change can merge, as a tag: `ready to merge`, or what it waits for. */
export function StandingTag({ standing }: { standing: PlanStanding }) {
  return (
    <span className={`tag ${standing.ready ? "ok" : standing.refused ? "bad" : ""}`} data-testid="standing">
      {standingWords(standing)}
    </span>
  );
}

/**
 * Each unmerged change to a mission's plan, with where its review stands
 * for the merge: the verdicts that count and why another does not, the
 * findings its planner has yet to answer or declined, and what changed
 * since the review.
 */
export function PlanChanges({ changes }: { changes: PlanStanding[] }) {
  return changes.map((s) => {
    const left = s.reviews.filter((r) => r.not_counted && r.verdict);
    const owed = otherRequirements(s);
    return (
      <div key={s.branch} className="standing" data-testid="plan-change">
        <p className="round">
          <StandingTag standing={s} /> {s.amendment ? "An amendment of this plan" : "This plan"} is on <span className="mono">{s.branch}</span>. Round {s.round}: {standingCounts(s)}.{goAheadWords(s) ? ` ${goAheadWords(s)}` : null}
        </p>
        {s.refused ? <p className="sub">{s.refused}</p> : null}
        {left.length + s.unanswered.length + s.declined.length + owed.length > 0 ? (
          <ul className="changes">
            {owed.map((message) => (
              <li key={message}>Still owed: {message}</li>
            ))}
            {left.map((r) => (
              <li key={r.name}>
                Review <span className="mono">{r.name}</span>
                {r.reviewer ? (
                  <>
                    {" "}
                    by <Identity id={r.reviewer} />
                  </>
                ) : null}{" "}
                does not count: {r.not_counted}.
              </li>
            ))}
            {s.unanswered.map((f) => (
              <li key={f.name}>
                <span className="mono">{f.name}</span> has no answer from the planner yet: {f.title}
              </li>
            ))}
            {s.declined.map((f) => (
              <li key={f.name}>
                <span className="mono">{f.name}</span> was declined ({f.reason}): {f.title}
              </li>
            ))}
          </ul>
        ) : null}
        {s.changed.length > 0 ? (
          <p className="sub changed">
            Changed since that review, which needs no new one: <Paths paths={s.changed} />
          </p>
        ) : null}
      </div>
    );
  });
}

const verdictStyle = {
  approve: [CircleCheck, "ok"],
  conditional: [CircleCheck, "review"],
  changes: [RotateCcw, "bad"],
  pending: [MessageSquareWarning, "dim"],
} as const;

export function ReviewList({ reviews, plan }: { reviews: Review[]; plan?: boolean }) {
  const fates = findingFates(reviews, plan);
  return (
    <ol className="timeline">
      {reviews.map((r) => {
        const [Icon, tone] = verdictStyle[r.verdict ?? "pending"];
        return (
          <li key={r.name}>
            <span className={`glyph ${tone}`}>
              <Icon size={15} />
            </span>
            <div className="grow">
              <div className="head">
                <b>
                  Round {r.round}: {r.verdict ? verdictWords[r.verdict] : "no verdict yet"}
                </b>
                <span className="ink2">
                  {r.reviewers.length > 0
                    ? r.reviewers.map((x, at) => (
                        <span key={at}>
                          {at > 0 ? ", " : null}
                          <Identity id={x} />
                        </span>
                      ))
                    : "no reviewer named"}
                  {r.model ? ` on ${r.model}` : ""}
                </span>
                <time dateTime={r.created_at}>{dateTime(r.created_at)}</time>
                <span className="mono muted">at {shortCommit(r.commit)}</span>
              </div>
              <ChangedSince review={r} plan={plan} />
              {r.findings.length > 0 ? (
                <>
                  <p className="sub">{plural(r.findings.length, "finding")}</p>
                  <Findings findings={r.findings} fates={fates} />
                </>
              ) : (
                <p className="sub">No findings.</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
