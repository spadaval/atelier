import { CircleCheck, MessageSquareWarning, RotateCcw } from "lucide-react";
import type { FindingRow } from "../api/FindingRow";
import type { Review } from "../api/Review";
import { findingFates, type Fate } from "../lib/findings";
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
                <span className={`glyph ${f.discharged_in ? "ok" : f.recommendation === "fix_now" ? "bad" : "review"}`}>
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

const verdictStyle = {
  approve: [CircleCheck, "ok"],
  conditional: [CircleCheck, "review"],
  changes: [RotateCcw, "bad"],
  pending: [MessageSquareWarning, "dim"],
} as const;

export function ReviewList({ reviews, plan }: { reviews: Review[]; plan?: boolean }) {
  const fates = findingFates(reviews);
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
