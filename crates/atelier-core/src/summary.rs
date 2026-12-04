//! Lifecycle window summaries for `atelier log --summary`: merged items,
//! time in each status, rounds, take-overs, skips by rule, disputes by
//! outcome, current open/blocked/deferred counts, and prioritized items for
//! thread reading. Computed from Git history and typed records; nothing
//! stores it.

use crate::actions::unsettled;
use crate::disputed::{disputes, Judged};
use crate::log::{history, Happened, Logged, PassedOver};
use crate::model::{MissionStatus, Named, Recommendation, Status};
use crate::records::MissionDir;
use crate::repo::on_base;
use crate::view::entries;
use crate::work::LIFECYCLE;
use crate::Repo;
use anyhow::Result;
use chrono::{DateTime, SubsecRound, Utc};
use std::collections::{BTreeMap, HashMap, HashSet};

/// The four active lifecycle statuses whose durations a window summary tracks,
/// in lifecycle order.
pub const TRACKED_STATUSES: [Status; 4] = [
    Status::Building,
    Status::InReview,
    Status::ChangesRequested,
    Status::Approved,
];

/// Maximum number of merged items selected for thread reading.
pub const THREAD_PICK_LIMIT: usize = 6;

/// Lifecycle metrics for one merged item in the window.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ItemMetrics {
    pub id: String,
    pub merged_at: DateTime<Utc>,
    /// Seconds spent in `[building, in_review, changes_requested, approved]`.
    pub status_secs: [u64; 4],
    pub rounds: usize,
    pub take_overs: usize,
    pub skips: Vec<String>,
    pub disputed: bool,
}

/// Median (stored doubled to avoid floats) and worst merged item for one
/// duration metric.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DurationSummary {
    pub status: Status,
    /// Twice the median duration in seconds.
    pub median_secs_x2: u64,
    /// Item with the longest duration (when > 0s), earliest merge breaking ties.
    pub worst: Option<(String, u64)>,
}

impl DurationSummary {
    /// Median duration rounded to whole minutes, halves up.
    pub fn median_minutes(&self) -> u64 {
        (self.median_secs_x2 + 60) / 120
    }

    /// Worst item and its duration rounded to whole minutes, halves up.
    pub fn worst_minutes(&self) -> Option<(&str, u64)> {
        self.worst
            .as_ref()
            .map(|(id, secs)| (id.as_str(), (*secs + 30) / 60))
    }
}

/// Median (stored doubled) and worst merged item for review rounds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoundsSummary {
    /// Twice the median round count.
    pub median_x2: u64,
    /// Item with the most rounds (when > 0), earliest merge breaking ties.
    pub worst: Option<(String, usize)>,
}

/// One merged item selected for thread reading, with why it was picked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ThreadPick {
    pub id: String,
    pub reason: String,
}

/// The complete lifecycle summary for a window (whole repo, one mission, or
/// one item).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Summary {
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    /// Merged items in the window, in merge-time order.
    pub merged: Vec<ItemMetrics>,
    pub durations: [DurationSummary; 4],
    pub rounds: RoundsSummary,
    pub take_overs: usize,
    pub disputes: BTreeMap<String, usize>,
    pub skips_total: usize,
    pub skips_by_rule: BTreeMap<String, usize>,
    /// Current open (non-proposed, non-finished) items counted by status in
    /// lifecycle order.
    pub open_by_status: Vec<(Status, usize)>,
    /// Current blocked open items counted by status in lifecycle order.
    pub blocked_by_status: Vec<(Status, usize)>,
    /// Current unsettled deferred findings on done items.
    pub unsettled_deferred: usize,
    /// Up to [`THREAD_PICK_LIMIT`] merged items to inspect first, in priority order.
    pub thread_picks: Vec<ThreadPick>,
    /// How many additional merged items qualified for thread reading beyond
    /// [`Summary::thread_picks`].
    pub more_thread_candidates: usize,
    pub passed_over: Vec<PassedOver>,
}

/// Computes the lifecycle summary for `repo` (all records, or one item or
/// mission `of`), over items merged in `[since, until]`. Returns `None` when
/// `of` names no known item or mission.
pub fn summarize(
    repo: &mut Repo,
    of: Option<&str>,
    since: Option<DateTime<Utc>>,
    until: Option<DateTime<Utc>>,
) -> Result<Option<Summary>> {
    // Read unfiltered history so items merged in the window keep their
    // pre-window start/submit/verdict transitions.
    let Some(full) = history(repo, of, None)? else {
        return Ok(None);
    };
    let end = until.unwrap_or_else(|| Utc::now().trunc_subsecs(0));
    let start = since.unwrap_or_else(|| full.actions.first().map_or(end, |logged| logged.time));

    // Identify items merged in `[since, end]` (inclusive), keeping merge order
    // and deduplicating by item ID (latest merge in window wins if repeated).
    let mut merged_order: Vec<(String, DateTime<Utc>)> = Vec::new();
    let mut merged_idx: HashMap<String, usize> = HashMap::new();
    for logged in &full.actions {
        if !matches!(logged.action, Happened::Merge { .. }) {
            continue;
        }
        let in_window = since.is_none_or(|s| logged.time >= s) && logged.time <= end;
        if !in_window {
            continue;
        }
        if let Some(&idx) = merged_idx.get(&logged.id) {
            merged_order[idx].1 = logged.time;
        } else {
            merged_idx.insert(logged.id.clone(), merged_order.len());
            merged_order.push((logged.id.clone(), logged.time));
        }
    }
    let merged_set: HashSet<&str> = merged_order.iter().map(|(id, _)| id.as_str()).collect();

    // Group all actions of each merged item (including before `since`).
    let mut by_item: HashMap<&str, Vec<&Logged>> = HashMap::new();
    for logged in &full.actions {
        if merged_set.contains(logged.id.as_str()) {
            by_item.entry(logged.id.as_str()).or_default().push(logged);
        }
    }

    // Current repository snapshot for disputes, open/blocked counts, and
    // unsettled deferred findings.
    let all_items = repo.everything()?;
    let located_missions = repo.all_missions()?;
    let mut missions: Vec<MissionDir> = located_missions
        .iter()
        .filter_map(|l| l.record().cloned())
        .collect();
    repo.published_stops(&located_missions, &mut missions)?;

    let scope = match of {
        None => Scope::All,
        Some(id) if located_missions.iter().any(|m| m.id == id) => Scope::Mission(id),
        Some(id) => Scope::Item(id),
    };
    let mission_filter = match scope {
        Scope::Mission(id) => Some(id),
        _ => None,
    };

    // Disputes for the window's merged items.
    let found_disputes = disputes(&all_items, &missions, mission_filter)?;
    let mut dispute_counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut disputed_items: HashSet<String> = HashSet::new();
    for rebuttal in &found_disputes.rebuttals {
        if !merged_set.contains(rebuttal.item.as_str()) {
            continue;
        }
        disputed_items.insert(rebuttal.item.clone());
        let label = match rebuttal.judged.last().map(|(_, judged)| judged) {
            None => "unreviewed",
            Some(Judged::Kept) => "kept",
            Some(Judged::Withdrawn) => "withdrawn",
            Some(Judged::Fixed) => "fixed",
            Some(Judged::Lowered(Recommendation::Defer)) => "deferred",
            Some(Judged::Lowered(Recommendation::NoAction)) => "no action",
            Some(Judged::Lowered(Recommendation::FixNow)) => "kept",
            Some(Judged::Decided(_)) => "decided",
        };
        *dispute_counts.entry(label.to_string()).or_default() += 1;
    }
    for nb in &found_disputes.not_built {
        if !merged_set.contains(nb.item.as_str()) {
            continue;
        }
        disputed_items.insert(nb.item.clone());
        *dispute_counts.entry("not built".to_string()).or_default() += 1;
    }

    let merged: Vec<ItemMetrics> = merged_order
        .into_iter()
        .map(|(id, merged_at)| {
            let actions = by_item.get(id.as_str()).map(Vec::as_slice).unwrap_or(&[]);
            let disputed = disputed_items.contains(&id);
            compute_item_metrics(id, merged_at, actions, disputed)
        })
        .collect();

    let durations = [0, 1, 2, 3].map(|idx| {
        let vals: Vec<u64> = merged.iter().map(|m| m.status_secs[idx]).collect();
        let median_secs_x2 = median_x2(&vals);
        let worst = worst_by(&merged, |m| m.status_secs[idx]);
        DurationSummary {
            status: TRACKED_STATUSES[idx],
            median_secs_x2,
            worst,
        }
    });

    let round_vals: Vec<u64> = merged.iter().map(|m| m.rounds as u64).collect();
    let rounds = RoundsSummary {
        median_x2: median_x2(&round_vals),
        worst: worst_by(&merged, |m| m.rounds as u64).map(|(id, r)| (id, r as usize)),
    };

    let take_overs: usize = merged.iter().map(|m| m.take_overs).sum();
    let mut skips_total = 0usize;
    let mut skips_by_rule: BTreeMap<String, usize> = BTreeMap::new();
    for item in &merged {
        for raw in &item.skips {
            skips_total += 1;
            *skips_by_rule.entry(skip_rule(raw).to_string()).or_default() += 1;
        }
    }

    let (thread_picks, more_thread_candidates) = pick_threads(&merged, &durations);

    // Current open and blocked items (non-proposed, non-finished).
    let mut all_entries = entries(&all_items, &missions, &repo.caller)?;
    let dropped_mission = |id: &String| {
        missions
            .iter()
            .find(|m| m.mission.id == *id)
            .is_some_and(|m| m.mission.status == MissionStatus::Dropped)
    };
    all_entries.retain(|e| !(e.proposed && e.mission.as_ref().is_some_and(dropped_mission)));

    let mut open_counts = [0usize; LIFECYCLE.len()];
    let mut blocked_counts = [0usize; LIFECYCLE.len()];
    for entry in &all_entries {
        if entry.proposed || entry.finished() {
            continue;
        }
        let in_scope = match scope {
            Scope::All => true,
            Scope::Mission(m) => entry.mission.as_deref() == Some(m),
            Scope::Item(i) => entry.id == i,
        };
        if !in_scope {
            continue;
        }
        if let Some(idx) = LIFECYCLE.iter().position(|s| *s == entry.status) {
            open_counts[idx] += 1;
            if !entry.waiting_on().is_empty() {
                blocked_counts[idx] += 1;
            }
        }
    }
    let open_by_status = counts_in_order(&open_counts);
    let blocked_by_status = counts_in_order(&blocked_counts);

    // Unsettled deferred findings on done items (matching `atelier list --deferred`).
    let own = match repo.named() {
        Some(Named::Record(id)) if repo.on_unmerged_branch_of(&id)? => Some(id),
        _ => None,
    };
    let mut unsettled_deferred = 0usize;
    for dir in repo.store().items()? {
        let in_scope = match scope {
            Scope::All => true,
            Scope::Mission(m) => dir.item.mission.as_deref() == Some(m),
            Scope::Item(i) => dir.item.id == i,
        };
        if !in_scope {
            continue;
        }
        let dir = match own.as_deref() == Some(dir.item.id.as_str()) {
            true => dir,
            false => on_base(dir),
        };
        unsettled_deferred += unsettled(&dir)?.len();
    }

    Ok(Some(Summary {
        start,
        end,
        merged,
        durations,
        rounds,
        take_overs,
        disputes: dispute_counts,
        skips_total,
        skips_by_rule,
        open_by_status,
        blocked_by_status,
        unsettled_deferred,
        thread_picks,
        more_thread_candidates,
        passed_over: full.passed_over,
    }))
}

#[derive(Clone, Copy)]
enum Scope<'a> {
    All,
    Mission(&'a str),
    Item(&'a str),
}

fn counts_in_order(counts: &[usize; LIFECYCLE.len()]) -> Vec<(Status, usize)> {
    LIFECYCLE
        .iter()
        .copied()
        .zip(counts.iter().copied())
        .filter(|(_, n)| *n > 0)
        .collect()
}

fn tracked_index(status: &str) -> Option<usize> {
    match status {
        "building" => Some(0),
        "in_review" => Some(1),
        "changes_requested" => Some(2),
        "approved" => Some(3),
        _ => None,
    }
}

fn compute_item_metrics(
    id: String,
    merged_at: DateTime<Utc>,
    actions: &[&Logged],
    disputed: bool,
) -> ItemMetrics {
    let mut status_secs = [0u64; 4];
    let mut active: Option<(&'static str, DateTime<Utc>)> = None;
    let mut rounds = 0usize;
    let mut take_overs = 0usize;
    let mut skips = Vec::new();

    for logged in actions {
        if let Some(mv) = logged.action.status_move() {
            if let Some((prev, entered_at)) = active {
                if let Some(idx) = tracked_index(prev) {
                    let delta = (logged.time - entered_at).num_seconds().max(0) as u64;
                    status_secs[idx] = status_secs[idx].saturating_add(delta);
                }
            }
            active = Some((mv.to, logged.time));
        }
        match &logged.action {
            Happened::Submit { .. } => rounds += 1,
            Happened::TakeOver { .. } | Happened::ReviewTakeOver { .. } => take_overs += 1,
            _ => {}
        }
        skips.extend(logged.skips.iter().cloned());
    }

    ItemMetrics {
        id,
        merged_at,
        status_secs,
        rounds,
        take_overs,
        skips,
        disputed,
    }
}

/// Twice the median of `values` (0 when empty). Keeping the value doubled
/// avoids floating-point rounding when converting to minutes or printing `.5`.
pub fn median_x2(values: &[u64]) -> u64 {
    if values.is_empty() {
        return 0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_unstable();
    let mid = sorted.len() / 2;
    if sorted.len() % 2 == 1 {
        sorted[mid].saturating_mul(2)
    } else {
        sorted[mid - 1].saturating_add(sorted[mid])
    }
}

/// Item with the largest non-zero score; ties break by earliest merge (first
/// in `items`, which is ordered by merge time).
fn worst_by(items: &[ItemMetrics], score: impl Fn(&ItemMetrics) -> u64) -> Option<(String, u64)> {
    let mut best: Option<(&str, u64)> = None;
    for item in items {
        let val = score(item);
        if val == 0 {
            continue;
        }
        if best.is_none_or(|(_, max)| val > max) {
            best = Some((item.id.as_str(), val));
        }
    }
    best.map(|(id, val)| (id.to_string(), val))
}

/// The rule name of a skip entry (`<rule>: <reason>`): the prefix up to the
/// first `" ("` or `": "`.
pub fn skip_rule(entry: &str) -> &str {
    let end = [entry.find(" ("), entry.find(": ")]
        .into_iter()
        .flatten()
        .min()
        .unwrap_or(entry.len());
    entry[..end].trim()
}

/// Prioritizes merged items for thread reading: disputed items first, then the
/// item longest in each tracked status in lifecycle order, then items with
/// more than one round (most rounds first), then items with any skip.
fn pick_threads(
    merged: &[ItemMetrics],
    durations: &[DurationSummary; 4],
) -> (Vec<ThreadPick>, usize) {
    let mut picks: Vec<ThreadPick> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut push = |id: &str, reason: String| {
        if seen.insert(id.to_string()) {
            picks.push(ThreadPick {
                id: id.to_string(),
                reason,
            });
        }
    };

    for item in merged {
        if item.disputed {
            push(&item.id, "disputed".to_string());
        }
    }
    for dur in durations {
        if let Some((id, mins)) = dur.worst_minutes() {
            let name = crate::say::status_name(dur.status);
            push(id, format!("longest {name} ({mins}m)"));
        }
    }
    let mut multi: Vec<&ItemMetrics> = merged.iter().filter(|m| m.rounds > 1).collect();
    multi.sort_by_key(|item| std::cmp::Reverse(item.rounds));
    for item in multi {
        push(&item.id, format!("{} rounds", item.rounds));
    }
    for item in merged {
        if !item.skips.is_empty() {
            let n = item.skips.len();
            let word = if n == 1 { "skip" } else { "skips" };
            push(&item.id, format!("{n} {word}"));
        }
    }

    let more = picks.len().saturating_sub(THREAD_PICK_LIMIT);
    picks.truncate(THREAD_PICK_LIMIT);
    (picks, more)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::log::Move;
    use crate::model::{ReviewName, Thread, Verdict};

    fn ts(secs: i64) -> DateTime<Utc> {
        DateTime::from_timestamp(1_700_000_000 + secs, 0).unwrap()
    }

    #[test]
    fn median_and_halves_up_rounding() {
        assert_eq!(median_x2(&[]), 0);
        assert_eq!(median_x2(&[90]), 180);
        assert_eq!(median_x2(&[30, 90]), 120);
        assert_eq!(median_x2(&[10, 50, 90, 200]), 140);

        let d = |s2| DurationSummary {
            status: Status::Building,
            median_secs_x2: s2,
            worst: None,
        };
        // 29.5s -> 0m; 30.0s -> 1m; 90.0s -> 2m
        assert_eq!(d(59).median_minutes(), 0);
        assert_eq!(d(60).median_minutes(), 1);
        assert_eq!(d(180).median_minutes(), 2);
    }

    #[test]
    fn skip_rule_stops_at_first_paren_or_colon() {
        assert_eq!(
            skip_rule("Every finding is fixed: lead overruled"),
            "Every finding is fixed"
        );
        assert_eq!(
            skip_rule("A status changes only as an action changes it (a -> b): manual"),
            "A status changes only as an action changes it"
        );
        assert_eq!(skip_rule("plain rule"), "plain rule");
    }

    #[test]
    fn item_metrics_accumulate_status_durations_and_counts() {
        let rev = ReviewName {
            round: 1,
            suffix: "aaaa".into(),
        };
        let rev2 = ReviewName {
            round: 2,
            suffix: "bbbb".into(),
        };
        let actions = [
            Logged {
                time: ts(0),
                commit: "c1".into(),
                id: "demo-1".into(),
                thread: Some(Thread("t1".into())),
                action: Happened::Start {
                    status: Some(Move {
                        from: Some("open"),
                        to: "building",
                    }),
                },
                skips: vec![],
                skipped_by: None,
            },
            Logged {
                time: ts(600),
                commit: "c2".into(),
                id: "demo-1".into(),
                thread: Some(Thread("t1".into())),
                action: Happened::Submit {
                    status: Move {
                        from: Some("building"),
                        to: "in_review",
                    },
                },
                skips: vec![],
                skipped_by: None,
            },
            Logged {
                time: ts(780),
                commit: "c3".into(),
                id: "demo-1".into(),
                thread: Some(Thread("t2".into())),
                action: Happened::Verdict {
                    review: rev,
                    verdict: Verdict::Changes,
                    status: Some(Move {
                        from: Some("in_review"),
                        to: "changes_requested",
                    }),
                },
                skips: vec![],
                skipped_by: None,
            },
            Logged {
                time: ts(1080),
                commit: "c4".into(),
                id: "demo-1".into(),
                thread: Some(Thread("t3".into())),
                action: Happened::TakeOver {
                    from: Thread("t1".into()),
                    status: None,
                },
                skips: vec![],
                skipped_by: None,
            },
            Logged {
                time: ts(1140),
                commit: "c5".into(),
                id: "demo-1".into(),
                thread: Some(Thread("t3".into())),
                action: Happened::Submit {
                    status: Move {
                        from: Some("changes_requested"),
                        to: "in_review",
                    },
                },
                skips: vec![],
                skipped_by: None,
            },
            Logged {
                time: ts(1260),
                commit: "c6".into(),
                id: "demo-1".into(),
                thread: Some(Thread("t4".into())),
                action: Happened::Verdict {
                    review: rev2,
                    verdict: Verdict::Approve,
                    status: Some(Move {
                        from: Some("in_review"),
                        to: "approved",
                    }),
                },
                skips: vec![],
                skipped_by: None,
            },
            Logged {
                time: ts(1380),
                commit: "c7".into(),
                id: "demo-1".into(),
                thread: Some(Thread("t3".into())),
                action: Happened::Merge {
                    status: Move {
                        from: Some("approved"),
                        to: "done",
                    },
                    trivial: None,
                },
                skips: vec!["Check failed: ok".into()],
                skipped_by: Some(Thread("t3".into())),
            },
        ];
        let refs: Vec<&Logged> = actions.iter().collect();
        let m = compute_item_metrics("demo-1".into(), ts(1380), &refs, true);
        // building: 600s, in_review: 180 + 120 = 300s, changes_requested: 360s, approved: 120s
        assert_eq!(m.status_secs, [600, 300, 360, 120]);
        assert_eq!(m.rounds, 2);
        assert_eq!(m.take_overs, 1);
        assert_eq!(m.skips.len(), 1);
        assert!(m.disputed);
    }

    #[test]
    fn thread_picks_follow_priority_deduplicate_and_cap_at_six() {
        let mk =
            |id: &str, merge_s: i64, secs: [u64; 4], rounds: usize, skip: bool, disputed: bool| {
                ItemMetrics {
                    id: id.into(),
                    merged_at: ts(merge_s),
                    status_secs: secs,
                    rounds,
                    take_overs: 0,
                    skips: if skip { vec!["r: why".into()] } else { vec![] },
                    disputed,
                }
            };
        let items = vec![
            mk("a", 10, [100, 0, 0, 0], 1, true, false),
            mk("b", 20, [300, 0, 0, 0], 2, false, true), // disputed + longest building
            mk("c", 30, [300, 120, 0, 0], 3, false, false), // tied building (b wins), longest in_review, 3 rounds
            mk("d", 40, [60, 0, 180, 0], 2, false, false),  // longest changes_requested
            mk("e", 50, [60, 0, 0, 240], 1, false, false),  // longest approved
            mk("f", 60, [60, 0, 0, 0], 2, false, false),    // 2 rounds
            mk("g", 70, [60, 0, 0, 0], 1, true, false),     // skip
            mk("h", 80, [60, 0, 0, 0], 1, true, false),     // skip (7th candidate)
        ];
        let durations = [0, 1, 2, 3].map(|idx| DurationSummary {
            status: TRACKED_STATUSES[idx],
            median_secs_x2: 0,
            worst: worst_by(&items, |m| m.status_secs[idx]),
        });
        let (picks, more) = pick_threads(&items, &durations);
        let ids: Vec<&str> = picks.iter().map(|p| p.id.as_str()).collect();
        // Order: disputed (b), longest building (b skipped), longest in_review (c),
        // longest changes_requested (d), longest approved (e), >1 round most first (c,b,d skipped -> f),
        // skips (a, g, h -> a takes 6th slot; g and h are 2 more).
        assert_eq!(ids, vec!["b", "c", "d", "e", "f", "a"]);
        assert_eq!(more, 2);
    }
}
