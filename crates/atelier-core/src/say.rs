//! What the actions that live here say: their results and refusals, and the
//! wording of a refusal of any action and of what it needs, which `status`
//! and the commands of `atelier-cli` print too. Moved from `atelier-cli`'s
//! `output.rs`, which keeps the rest.

use crate::actions::{on_mission, row, Action, Condition, Refusal, Role, Unfixed, ROUND_CAP};
use crate::model::{FindingName, MissionStatus, Settlement, Status, Thread, Verdict};
use crate::records::Problem;
use crate::skip::Refused;
use crate::Entry;
use std::path::Path;

pub fn status_name(status: Status) -> &'static str {
    match status {
        Status::Open => "open",
        Status::Building => "building",
        Status::InReview => "in review",
        Status::ChangesRequested => "changes requested",
        Status::Approved => "approved",
        Status::Done => "done",
        Status::Dropped => "dropped",
    }
}

/// The status of `entry`'s item as views show it: an approval with
/// conditions still to meet is not shown as plain `approved`.
pub fn entry_status(entry: &Entry) -> String {
    format!("{}{}", status_name(entry.status), fixes(entry))
}

/// What follows the status of an item approved on conditions still open:
/// how many fixes are left to make, and how many wait on the lead.
pub fn fixes(entry: &Entry) -> String {
    let waiting = (entry.fixes.iter())
        .filter(|c| matches!(c, Condition::WaitsOnLead { .. }))
        .count();
    let to_make = match entry.fixes.len() - waiting {
        0 => String::new(),
        1 => ", 1 fix to make".into(),
        n => format!(", {n} fixes to make"),
    };
    let waits = match waiting {
        0 => String::new(),
        1 => ", 1 condition waits on the lead".into(),
        n => format!(", {n} conditions wait on the lead"),
    };
    to_make + &waits
}

pub fn command(action: Action, id: &str) -> String {
    match action {
        Action::Start | Action::TakeOver | Action::Review => {
            format!("atelier {} {id}", row(action).command)
        }
        Action::StartNew => "atelier start --new \"<title>\"".into(),
        Action::StartMission => "atelier start --mission \"<title>\"".into(),
        Action::StartBacklog => "atelier start --backlog <slug>".into(),
        Action::MergeTrivial => "atelier merge --trivial \"<why>\"".into(),
        Action::Drop => format!("atelier drop {id} --reason \"<why>\""),
        Action::Close => format!("atelier close {id} \"<result>\""),
        Action::CloseMission => format!("atelier close {id}"),
        _ => format!("atelier {}", row(action).command),
    }
}

pub fn goal(action: Action, status: Status) -> &'static str {
    match action {
        Action::Start | Action::StartNew | Action::StartMission | Action::StartBacklog => {
            "start it"
        }
        Action::SubmitBacklog | Action::SubmitMission => "submit it",
        Action::MergeBacklog | Action::MergeMission => "merge it",
        Action::TakeOver => "take it over",
        Action::Submit if status == Status::ChangesRequested => "return it to review",
        Action::Submit => "submit it for review",
        Action::Review => "review it",
        Action::VerdictChanges | Action::VerdictApprove | Action::VerdictConditional => {
            "record your verdict"
        }
        Action::Merge | Action::MergeTrivial => "merge it",
        Action::Drop => "drop it",
        Action::Close | Action::CloseMission => "close it",
        Action::PlanVerdictChanges | Action::PlanVerdictApprove => "record your verdict",
        Action::Lead => "lead it",
        Action::Settle => "settle it",
    }
}

pub fn condition(id: &str, condition: &Condition) -> String {
    format!("  [ ] {}", condition_text(id, condition))
}

/// What `condition` needs, and what stands instead, in one line: also the
/// rule a skip of it names.
pub fn condition_text(id: &str, condition: &Condition) -> String {
    match condition {
        Condition::Blocked {
            id: blocker,
            status: Some(status),
        } => format!("{blocker} is done (it is {})", status_name(*status)),
        Condition::Blocked { id: blocker, status: None } => {
            format!("{blocker} is done (no item {blocker} is found)")
        }
        Condition::MissionNotOpen { id: mission, status: Some(MissionStatus::Draft) } => format!(
            "Mission {mission} is agreed (its record on the base is an old `draft`, which is proposed: its plan merges once two plan reviews approve it)"
        ),
        Condition::MissionNotOpen { id: mission, status: Some(MissionStatus::Dropped) } => format!(
            "Mission {mission} is not dropped (it was stopped, so none of its items starts or merges)"
        ),
        Condition::MissionNotOpen { id: mission, status: Some(status) } => {
            format!("Mission {mission} is not dropped (it is {})", status.name())
        }
        Condition::MissionNotOpen { id: mission, status: None } => format!(
            "Mission {mission} is agreed (no mission {mission} is in the base's last commit: it is on the base once its plan merges)"
        ),
        Condition::BranchExists => format!(
            "No branch {id} exists yet (one does; if nothing on it is needed, delete it with `git branch -D {id}`)"
        ),
        Condition::NoBranch => format!("Branch {id} exists"),
        Condition::Unticked(line) => format!("Done when: {line}"),
        Condition::NoReport => "Report: written under `## Report`".into(),
        Condition::NoResponse { finding, title, rebutted: false } => {
            format!("Finding {finding} (fix now): {title}")
        }
        Condition::NoResponse { finding, title, rebutted: true } => format!(
            "Finding {finding} (fix now): {title} (a reviewer kept its rebuttal, and a rebuttal gets one try: fix it, or answer it with `atelier respond {finding} --not-built '<reason>'` for your mission's lead to rule on)"
        ),
        Condition::FormerImplementer => format!("You have never implemented {id}"),
        Condition::Decided(finding) => format!(
            "Finding {finding} has no `Decided:` line and carries no finding a decision settled (nothing decides a finding now: close a carried one with `Now: withdrawn`, or keep it at defer or no action and say why)"
        ),
        Condition::NoOpenFinding => "Your review file holds an open fix-now finding (it holds none; with nothing to fix, run `atelier verdict approve`)".into(),
        Condition::OpenFinding { finding, title } => {
            format!("No fix-now finding is open; {finding} is: {title}")
        }
        Condition::Uncarried { finding, title } => format!(
            "Your review file carries {finding}, which an earlier round left open: {title} (a conditional verdict judges each: carry it with `Was: {finding}` and `Now: fixed`, `withdrawn` or `kept`, and a kept one becomes a condition)"
        ),
        Condition::Unfixed { finding, title, why } => {
            format!("Condition {finding} of the approval is fixed: {title} ({})", unfixed(finding, why))
        }
        Condition::ConditionRebutted { finding, title } => format!(
            "Condition {finding} of the approval is fixed: {title} (you rebutted it, and a rebuttal is a reviewer's to judge: run `atelier submit` for a fresh review)"
        ),
        Condition::WaitsOnLead { finding, title, reason } => format!(
            "No fix-now finding waits on the lead; {finding} does: {title} (not built: {reason})"
        ),
        Condition::NoApproval => "A review of the latest round approves it (none does)".into(),
        Condition::MissingReviewedCommit(commit) => format!(
            "The approved requirements can be checked (reviewed commit {commit} is missing from this clone)"
        ),
        Condition::ChangedRequirements { round, commit, changed } => format!(
            "The requirements match commit {}, which round {round} approved (changed: {})",
            short(commit),
            some(changed)
        ),
        Condition::Uncommitted(paths) => format!(
            "Every change to a tracked file or to this item's directory is committed (these are not: {})",
            some(paths)
        ),
        Condition::Reviewed => {
            "Nobody has reviewed it (it has a review file, so it merges once approved, with `atelier merge`)".into()
        }
        Condition::ItemOpen { id: item, status } => {
            format!("{item} is done or dropped (it is {})", status_name(*status))
        }
        Condition::NoResult => "Result: written under `## Result`".into(),
        Condition::NoFinding(finding) => {
            format!("A review of {id} has a finding {finding} (none does)")
        }
        Condition::NotDeferred(finding) => format!(
            "Finding {id}/{finding} is deferred, by its recommendation or by a decision (it is not)"
        ),
        Condition::Settled {
            finding,
            settlement,
        } => format!(
            "Finding {id}/{finding} is not settled yet (it was {})",
            settled(settlement)
        ),
        Condition::Invalid(problem) | Condition::MalformedResponse(problem) => valid(problem),
    }
}

/// Why condition `finding` of a conditional approval is not met yet.
fn unfixed(finding: &FindingName, why: &Unfixed) -> String {
    match why {
        Unfixed::NoResponse => format!(
            "fix it, commit the fix, and run `atelier respond {finding} --fixed`, which answers it with that commit; or, if it is wrong, `atelier respond {finding} --rebutted '<fact>'`"
        ),
        Unfixed::Conflicting => format!(
            "Responses answer it more than once, in different ways: answer it again with `atelier respond {finding} --fixed <commit>`, which leaves that one line"
        ),
        Unfixed::NoCommit(commit) => {
            format!("`fixed in {commit}` names no single commit in this clone")
        }
        Unfixed::NotAfterVerdict { commit, verdict } => format!(
            "`fixed in` names {}, which is not after {}, the commit that recorded the conditional verdict: name the commit that fixed it, with `atelier respond {finding} --fixed <commit>`",
            short(commit),
            short(verdict)
        ),
        Unfixed::NotOnBranch { commit } => {
            format!("`fixed in` names {}, which is not in the branch's history", short(commit))
        }
        Unfixed::NoVerdictCommit => {
            "no commit on the branch records the conditional verdict, so no fix can follow it: commit the review file".into()
        }
    }
}

/// The rule that every record is valid, as `problem` breaks it.
pub fn valid(problem: &Problem) -> String {
    format!("Every record is valid ({problem})")
}

pub fn role_name(role: Role) -> &'static str {
    match role {
        Role::Planner => "planner",
        Role::Implementer => "implementer",
        Role::Reviewer => "reviewer",
        Role::Lead => "lead",
    }
}

/// The rules `refusal` of `action` on `id` says are broken, each in one line,
/// as a skip names them.
pub fn rules(action: Action, id: &str, refusal: &Refusal) -> Vec<String> {
    vec![match refusal {
        Refusal::Role(role) => format!(
            "`atelier {}` is run by {id}'s {}, not its {}",
            row(action).command,
            role_name(row(action).role),
            role_name(*role)
        ),
        Refusal::From { action, status } => rule_from(id, row(*action).from, *status),
        Refusal::FromMission { action, status } => {
            rule_mission_from(id, on_mission(*action).1, *status)
        }
        Refusal::NotHolder { role, holder } => format!(
            "You hold {id} as its {} ({} does)",
            role_name(*role),
            holder
                .as_ref()
                .map_or("nobody".to_string(), Thread::to_string)
        ),
        Refusal::Unmet(unmet) => return unmet.iter().map(|c| condition_text(id, c)).collect(),
        Refusal::Record(problem) => problem.to_string(),
    }]
}

/// The rule that `id` is one of `from`, which it is not.
pub fn rule_from(id: &str, from: &[Status], status: Status) -> String {
    let from: Vec<&str> = from.iter().map(|s| status_name(*s)).collect();
    one_of(id, &from, status_name(status))
}

/// [`rule_from`], of a mission's status.
pub fn rule_mission_from(id: &str, from: &[MissionStatus], status: MissionStatus) -> String {
    let from: Vec<&str> = from.iter().map(|s| s.name()).collect();
    one_of(id, &from, status.name())
}

fn one_of(id: &str, from: &[&str], is: &str) -> String {
    format!("{id} is {} (it is {is})", from.join(" or "))
}

/// The rule that planning, or with `settle` the settling of a finding,
/// happens on the base `base`, not on `branch`.
/// What an entry needs and the command that follows, or what to do when no
/// command of the caller's follows. `dropped` is why the item was dropped,
/// from its record.
pub fn next(entry: &Entry, dropped: Option<&str>) -> String {
    let id = &entry.id;
    let Some(action) = entry.next else {
        if entry.reviewed.is_some() && !entry.holds {
            return "Your review is done, and nothing on this item is yours to do. Say so to whoever started you, and stop.\n".into();
        }
        return match entry.status {
            Status::InReview => match &entry.reviewer {
                Some(reviewer) => format!(
                    "Thread {reviewer} holds this round's review. Wait for its verdict, then run `atelier status`.\n"
                ),
                None => format!(
                    "No reviewer has opened this round's review yet.\n{}",
                    start_reviewer(id, entry.worktree.as_deref())
                ),
            },
            Status::Dropped => match dropped {
                Some(why) => format!("It was dropped: {why}\nNothing is left to do on it.\n"),
                None => "It was dropped; nothing is left to do on it.\n".into(),
            },
            _ => "Nothing is left to do on it.\n".into(),
        };
    };
    let mut text = String::new();
    if action == Action::Submit && entry.status == Status::Approved {
        for requirement in &entry.needs {
            if !entry.unmet.contains(requirement) {
                text += &format!("{}\n", condition(id, requirement));
            }
        }
    }
    text + &needed(action, entry, &entry.unmet)
}

/// [`needs`] of `action` on `entry`'s item, except that at the round cap
/// the lead's ruling stands in for the command that submits it again.
fn needed(action: Action, entry: &Entry, unmet: &[Condition]) -> String {
    let (id, status) = (&entry.id, entry.status);
    if action == Action::Merge && !entry.holds && unmet.iter().any(Condition::requires_resubmit) {
        return lacking(action, status, id, unmet)
            + "The implementer must run `atelier submit` for a fresh review.\n";
    }
    match (action, entry.capped) {
        (Action::Submit, Some(round)) => format!(
            "{}{}Take it to your mission's lead, or with no mission to the thread that started you, and wait for the ruling.\n{}",
            lacking(action, status, id, unmet),
            cap_reached(id, round),
            cap_rulings(id, round),
        ),
        _ => needs(action, status, id, unmet),
    }
}

/// That round `round` of item `id` asked for changes at the cap.
fn cap_reached(id: &str, round: u32) -> String {
    format!("Automated review of {id} reached its {ROUND_CAP}-round cap: round {round} asked for changes.\n")
}

/// How item `id`, at the cap since round `round`, is settled.
fn cap_rulings(id: &str, round: u32) -> String {
    format!(
        "The lead rules one of: merge it as it stands with `ATELIER_SKIP=\"<ruling>\" atelier merge` on its branch; adjust its Scope or Done when; drop it with `{}`; or fix it. Once the lead rules to fix it, the implementer fixes and commits, and `atelier submit` opens round {}.\n",
        command(Action::Drop, id),
        round + 1
    )
}

/// What the lead of item `id`'s mission is told of it at the cap.
pub fn cap_for_lead(id: &str, round: u32) -> String {
    format!(
        "{}Settling it is yours.\n{}",
        cap_reached(id, round),
        cap_rulings(id, round)
    )
}

/// What ends the review of a change to mission `id`'s plan whose last
/// `splits` rounds split.
pub fn plan_split_exit(id: &str, splits: usize) -> String {
    format!(
        "Plan review of mission {id} stops: its last {splits} rounds on this change split, one approving and one asking for changes. Bring the open findings to the human to rule. On their ruling, merge it as it stands with `ATELIER_SKIP=\"<ruling>\" atelier merge`; amend it, commit, and open another round with `ATELIER_SKIP=\"<ruling>\" atelier submit`; or drop the change.\n"
    )
}

/// How an implementer gets its item reviewed. The task names `checkout`,
/// the one on the item's branch: a new thread often starts in the main
/// checkout, where `review` is refused.
pub fn start_reviewer(id: &str, checkout: Option<&Path>) -> String {
    let at = match checkout {
        Some(path) => quoted(&path.display().to_string()),
        None => format!("a checkout of {id}'s branch"),
    };
    let task = format!("In {at}, run atelier review {id} and follow what it prints.");
    handoff(
        "A reviewer",
        &[task],
        "Then wait for its verdict, and run `atelier status`.",
    )
}

/// The line that has `who` started as another thread with each of
/// `tasks`, then says what to do meanwhile. A Codex subagent has an
/// identity of its own and a Claude Code one has its parent's
/// (`crate::identity`), so the line says which may be used. It says
/// starting it is the caller's own job and part of its task, so the caller
/// starts it unasked: told less, a Codex thread waited for its user's word,
/// and a Claude Code thread started as T3's child, told to start no agent
/// unless its task said so, stopped for its lead. A task has no backticks:
/// pasted into a double-quoted shell argument, they would run the command
/// as the caller.
pub fn handoff(who: &str, tasks: &[String], then: &str) -> String {
    let (start, give) = match tasks.len() {
        1 => ("one", "this task"),
        _ => ("one for each task", "its task"),
    };
    let mut text = format!(
        "{who} must be a thread other than yours, and starting it is your job: it is part of the task you were given, even as another thread's child or subagent, and nobody else will start it. So start {start} yourself now, without waiting to be asked. Under Codex a subagent you start is one; under Claude Code a subagent runs as your thread and is refused, so use your harness's tool for a new agent thread. Give it fresh context, not a fork of yours, and give it {give}:\n"
    );
    for task in tasks {
        text += &format!("  {task}\n");
    }
    text + then + "\n"
}

/// What a thread that holds nothing on item `id` is told on its branch:
/// `offer`, what it is told otherwise (to take it over, or, for a reviewer
/// whose review is done, to stop), except that the lead of its mission,
/// `leads`, is not offered the item.
pub fn visiting(id: &str, leads: Option<&str>, offer: &str) -> String {
    match leads {
        Some(mission) => format!("You lead mission {mission}, which {id} is in: its implementer builds it, and you take it over only with your reason in its Report.\n"),
        None => offer.to_string(),
    }
}

/// The conditions of `action` that do not hold, and how to meet them.
fn lacking(action: Action, status: Status, id: &str, unmet: &[Condition]) -> String {
    let mut text = String::new();
    if !unmet.is_empty() {
        text += &format!("To {}:\n", goal(action, status));
        for unmet in unmet {
            text += &condition(id, unmet);
            text += "\n";
        }
        if unmet
            .iter()
            .any(|c| matches!(c, Condition::MalformedResponse(_)))
        {
            text += MALFORMED;
        }
        // A concrete line: agents copied "Finding <name>" from the list
        // above, or wrote prose under the line.
        if let Some(finding) = unmet.iter().find_map(|c| match c {
            Condition::NoResponse { finding, .. } => Some(finding),
            _ => None,
        }) {
            text += &answer_with(finding);
        }
        if unmet
            .iter()
            .any(|c| matches!(c, Condition::WaitsOnLead { .. }))
        {
            text += "A finding answered `not built` waits on the lead of the item's mission, or with no mission on the thread that started its implementer; the implementer passes no rule on its own work. The lead rules: to have it built, it tells the implementer, who fixes it and runs `atelier submit`; to merge without it, it gives its ruling as the reason on this branch: `ATELIER_SKIP=\"<ruling>\" atelier merge`.\n";
        }
        if unmet
            .iter()
            .any(|c| matches!(c, Condition::OpenFinding { .. }))
        {
            text += "A finding that stands needs `atelier verdict changes`. A carried one closes when your file says `Now: fixed` or `Now: withdrawn` for it, or keeps it at `Recommendation: defer` or `no action` with a line that says why.\n";
        }
        if unmet.iter().any(|c| matches!(c, Condition::Uncommitted(_))) {
            text += "Commit them, or set them aside with `git stash`.\n";
        }
    }
    text
}

/// Whose a malformed response is to fix, and how.
const MALFORMED: &str = "The item's implementer fixes each malformed line under `### Responses`: it holds one line per finding, in one of those forms, and nothing else. Delete the line, and answer its finding with `atelier respond <finding>`, which writes one that reads.\n";

/// How an implementer answers each open finding of its item, with
/// `finding` as the example. The text of an answer is in single quotes: a
/// finding's title is often code in backticks, which a shell would run
/// inside double quotes.
fn answer_with(finding: &FindingName) -> String {
    format!(
        "Answer each finding with `atelier respond`, which writes its line under `### Responses` in the Report: `atelier respond {finding} --fixed` once its fix is committed, which names the last commit, or the one given after `--fixed`; `atelier respond {finding} --rebutted '<fact>'` where it is wrong, which the next round's reviewer keeps or withdraws; or `atelier respond {finding} --not-built '<reason>'` where it is real and not worth building, which takes it to your mission's lead, who rules on it.\n"
    )
}

/// The malformed responses of `entry`'s item, where what it needs next does
/// not list them already, as while it waits for its review.
pub fn malformed(entry: &Entry) -> String {
    let listed = |c: &Condition| matches!(c, Condition::MalformedResponse(_));
    if entry.malformed.is_empty() || entry.unmet.iter().any(listed) {
        return String::new();
    }
    let mut text = "Not valid:\n".to_string();
    for problem in &entry.malformed {
        text += &condition(&entry.id, problem);
        text += "\n";
    }
    text + MALFORMED
}

/// [`lacking`], then the command of `action`.
pub fn needs(action: Action, status: Status, id: &str, unmet: &[Condition]) -> String {
    let mut text = lacking(action, status, id, unmet);
    if action == Action::Merge && unmet.iter().any(Condition::requires_resubmit) {
        return text + &format!("Then: {}\n", command(Action::Submit, id));
    }
    let or = match action {
        Action::VerdictApprove | Action::PlanVerdictApprove => {
            " (or `atelier verdict changes`, once your file holds a fix-now finding)"
        }
        // Conditional needs what changes does, so it is offered once that holds.
        Action::VerdictChanges if unmet.is_empty() => {
            " (or `atelier verdict conditional`, if every open fix-now finding passes the brief's test for it)"
        }
        _ => "",
    };
    if action == Action::Submit {
        // The reviewer reviews the branch's last commit.
        text +=
            "`atelier submit` commits only the item's directory, so commit your change first.\n";
    }
    if action == Action::TakeOver {
        // Another thread holds it; taking it over is a choice, not a next step.
        return text
            + &format!(
                "Only if you mean to take it over from its holder: {}\n",
                command(action, id)
            );
    }
    text + &format!("Then: {}{or}\n", command(action, id))
}

/// `entry` is what `status` shows the caller, which a refusal of the
/// item's status or of the action's conditions ends with, and `dropped` why
/// the item was dropped.
pub fn refusal(
    action: Action,
    refusal: &Refusal,
    caller: &Thread,
    id: &str,
    entry: Option<&Entry>,
    dropped: Option<&str>,
) -> Refused {
    let shown = || entry.expect("a refusal that says what comes next has the entry");
    match refusal {
        Refusal::Role(Role::Reviewer) => {
            format!("You are the reviewer of {id}. Reviewers run `review` and `verdict`.\n").into()
        }
        Refusal::Role(Role::Implementer) => format!(
            "You are the implementer of {id}. Implementers run `start`, `submit` and `merge`.\n"
        ).into(),
        Refusal::Role(Role::Planner | Role::Lead) => {
            unreachable!("no thread holds a planner's, a lead's or a decider's role on an item")
        }
        Refusal::From { action, status } => {
            let from: Vec<&str> = row(*action).from.iter().map(|s| status_name(*s)).collect();
            Refused::then(
                format!(
                    "{id} is {}, and `atelier {}` runs on an item that is {}. Nothing changed.\n",
                    status_name(*status),
                    row(*action).command,
                    from.join(", "),
                ),
                next(shown(), dropped),
            )
        }
        Refusal::FromMission { .. } => {
            unreachable!("an item's action is never refused for a mission's status")
        }
        Refusal::NotHolder {
            role: Role::Reviewer,
            holder: Some(holder),
        } => Refused::then(
            format!("You (thread {caller}) do not hold this round's review of {id}; {holder} does. Nothing changed.\n"),
            format!("To take it over: atelier review {id}"),
        ),
        Refusal::NotHolder {
            role: Role::Reviewer,
            holder: None,
        } => Refused::then(
            format!("No review of {id} is open in this round. Nothing changed.\n"),
            format!("To open one: atelier review {id}"),
        ),
        Refusal::NotHolder { holder, .. } => {
            let holder = match holder {
                Some(thread) => format!("{thread} does"),
                None => "nobody does".into(),
            };
            Refused::then(
                format!("You (thread {caller}) do not hold {id}; {holder}. Nothing changed.\n"),
                format!("To take it over: atelier start {id}"),
            )
        }
        Refusal::Unmet(unmet) => format!(
            "`{}` refused; nothing changed.\n{}",
            command(action, id),
            needed(action, shown(), unmet)
        )
        .into(),
        Refusal::Record(problem) => format!("{problem}\n").into(),
    }
}

pub fn no_item(id: &str, base: &str) -> Refused {
    Refused::then(
        format!("No item {id} is on the base branch {base} or on a branch named {id}. Nothing changed.\n"),
        "`atelier status` lists the items you can start.".into(),
    )
}

/// `word` as one shell word: as it is when it holds nothing a shell reads,
/// else in single quotes.
pub fn quoted(word: &str) -> String {
    let plain = !word.is_empty()
        && word
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_-./:@%+=,".contains(c));
    match plain {
        true => word.to_string(),
        false => format!("'{}'", word.replace('\'', "'\\''")),
    }
}

/// `git` as a printed command starts it, with `-C` for the checkout `at`
/// where paths from the root need it.
pub fn git_command(at: Option<&Path>) -> String {
    match at {
        Some(at) => format!("git -C {}", quoted(&at.display().to_string())),
        None => "git".into(),
    }
}

/// The Git command that commits `paths`, and only them, with `message`
/// and `trailers`, the [`crate::Skip::trailers`] of the command that wrote
/// them: the commit is the one place `log` reads a skip from. `at` is the
/// checkout they are in, which the command names with `-C` when the caller
/// is not at its root (see [`crate::Repo::git_at`]).
pub fn commit_line(
    at: Option<&Path>,
    paths: &[String],
    message: &str,
    trailers: &[String],
) -> String {
    let git = git_command(at);
    let paths: Vec<String> = paths.iter().map(|path| quoted(path)).collect();
    let paths = paths.join(" ");
    let trailers: String = (trailers.iter())
        .map(|trailer| format!(" --trailer {}", quoted(trailer)))
        .collect();
    format!("{git} add -- {paths} && {git} commit -m \"{message}\"{trailers} -- {paths}")
}

/// What a planning command prints once it has written `paths`, which are
/// in the checkout `at` names, as for [`commit_line`] with the trailers of
/// the rules it passed, `trailers`.
pub fn planned(
    said: &str,
    guidance: &Guidance,
    at: Option<&Path>,
    paths: &[String],
    message: &str,
    trailers: &[String],
) -> String {
    let mut text = format!("{said}Wrote, and did not commit:\n");
    for path in paths {
        text += &format!("  {path}\n");
    }
    text += &match guidance {
        Guidance::Branch => "It counts once it is committed and its branch is merged: commit it, then run `atelier submit` and `atelier merge` on that branch.\n".into(),
        Guidance::Settle(id) => format!(
            "Once committed, it reaches the base when {id} merges.\n"
        ),
        Guidance::Filed(id) => format!(
            "Write it, then commit it: it reaches the base when {id} merges.\n"
        ),
        Guidance::Own => String::new(),
    };
    text + &format!("Then: {}\n", commit_line(at, paths, message, trailers))
}

/// What a record write says of how its change reaches the base.
pub enum Guidance {
    /// By the merge of the backlog or mission branch it is on.
    Branch,
    /// In the merge of item `0`, whose branch it is on, outside its
    /// directory.
    Settle(String),
    /// In the merge of item `0`, on whose branch a new item was filed.
    Filed(String),
    /// It is the item's own, on its branch: what the command said already
    /// says what follows.
    Own,
}

pub fn not_committed() -> String {
    "The commit failed, so the record is as it was. Fix what Git says below, then run the command again".into()
}

/// Where to run a command that runs on the base branch `base`, which
/// `checkout`, if any, has checked out.
pub fn on_base(base: &str, checkout: Option<&Path>) -> String {
    match checkout {
        Some(path) => format!(
            "Run it in {}, which has {base} checked out.",
            path.display()
        ),
        None => format!("Run it in a checkout of {base}, as after `git switch {base}`."),
    }
}

pub fn on_base_checkout(command: &str, base: &str) -> Refused {
    Refused::then(
        format!(
            "`atelier {command}` refused; nothing written.\nThis checkout has the base branch {base} out, and nothing is written there: only a merge writes {base}, and the pre-commit hook refuses a record change committed on it.\n"
        ),
        "Make the branch the change belongs on, and run this there: `atelier start --backlog <slug>` for a record change tied to no item or mission, `atelier start --mission \"<title>\"` for a new mission, or `atelier start <id>` for an item's own work. Run in this checkout, `start` makes the branch without switching it, and prints the `git worktree add` that gives the branch a checkout of its own.".to_string(),
    )
}

pub fn rule_on_base(base: &str) -> String {
    format!("Nothing is written in the checkout of the base branch {base}")
}

pub fn on_detached_head(command: &str, base: &str) -> Refused {
    Refused::then(
        format!(
            "`atelier {command}` refused; nothing written.\nThis checkout is on a detached HEAD, and a commit made there is on no branch, so it would never reach {base}.\n"
        ),
        "Make the branch the change belongs on, and run this there: `atelier start --backlog <slug>` for a record change tied to no item or mission, or `atelier start <id>` for an item's own work.".to_string(),
    )
}

pub fn rule_on_detached_head(command: &str) -> String {
    format!("`atelier {command}` writes on a branch, not on a detached HEAD")
}

/// A record change that belongs on a backlog branch, run on the branch of
/// item `id`.
pub fn belongs_on_backlog(command: &str, id: &str, branch: &str) -> Refused {
    Refused::then(
        format!(
            "`atelier {command}` refused; nothing written.\nThis checkout is on {branch}, the branch of item {id}, and this change is not {id}'s: it would reach the base in {id}'s merge.\n"
        ),
        "Run it on a backlog branch, made with `atelier start --backlog <slug>`, or on a mission's branch for that mission's plan.".to_string(),
    )
}

pub fn rule_belongs_on_backlog(command: &str, branch: &str) -> String {
    format!("`atelier {command}` writes on a backlog or mission branch, not on the item branch {branch}")
}

/// A new item filed on `branch`, of item `id`, which at `status` will not
/// merge.
pub fn files_on_unmerging(command: &str, id: &str, branch: &str, status: Status) -> Refused {
    Refused::then(
        format!(
            "`atelier {command}` refused; nothing written.\nThis checkout is on {branch}, the branch of item {id}, which is {}: only a started item's branch merges, so an item filed here would not reach the base.\n",
            status_name(status)
        ),
        "Run it on a backlog branch, made with `atelier start --backlog <slug>`.".to_string(),
    )
}

pub fn rule_files_on_unmerging(command: &str, branch: &str) -> String {
    format!("`atelier {command}` writes on a branch that will merge, and {branch} will not")
}

/// A drop of started item `id`, run on neither a backlog branch nor its
/// branch `branch`, which `checkout`, if any, has out.
pub fn drop_off_branch(
    id: &str,
    branch: &str,
    here: Option<&str>,
    checkout: Option<&Path>,
) -> Refused {
    let there = match checkout {
        Some(path) => format!("in {}, which has {branch} checked out", path.display()),
        None => format!("in a checkout of {branch}"),
    };
    Refused::then(
        format!(
            "`atelier drop {id}` refused; nothing written.\n{id} is started, so it is dropped on a backlog branch or on its own branch {branch}; this checkout is on {}.\n",
            place(here)
        ),
        format!("Run it on a backlog branch, made with `atelier start --backlog drop-{id}`, or {there}."),
    )
}

pub fn rule_drop_off_branch(id: &str, branch: &str) -> String {
    format!("A started item {id} is dropped on a backlog branch or its own branch {branch}")
}

/// How a finding was settled, after "it was".
pub fn settled(settlement: &Settlement) -> String {
    match settlement {
        Settlement::Taken { item, by } => format!("taken into {item} by {by}"),
        Settlement::Dropped { by, reason } => format!("dropped by {by}: {reason}"),
    }
}

/// A planning command's write failed. `created` says it had written a new
/// item, which it removes, and `left` names the directories of those it
/// could not remove.
pub fn write_failed(command: &str, created: bool, left: &[String]) -> String {
    let failed = format!("`atelier {command}` could not write its records");
    match (created, left) {
        (false, _) => failed,
        (true, []) => {
            format!("{failed}, so it removed the new item it had written; nothing changed")
        }
        (true, left) => format!(
            "{failed}, and could not remove the new item it had written; remove {} by hand",
            left.join(" and ")
        ),
    }
}

/// The problems a planning command found in what it would write, with
/// paths shown from the checkout's root.
pub fn invalid(command: &str, root: &Path, problems: &[Problem]) -> Refused {
    let mut text = format!("`atelier {command}` refused; nothing changed.\n");
    for problem in problems {
        text += &format!("  {}\n", from_root(root, problem));
    }
    let next = "Correct what each names, in the command or in the record, then run it again.";
    Refused::then(text, next.into())
}

/// `problem` with its file's path from the checkout's root.
pub fn from_root(root: &Path, problem: &Problem) -> Problem {
    let file = problem.file.strip_prefix(root).unwrap_or(&problem.file);
    Problem {
        file: file.to_path_buf(),
        ..problem.clone()
    }
}

pub fn unknown(id: &str) -> String {
    format!("  {id}: no item or mission has this ID in this checkout or on a branch\n")
}

pub fn place(branch: Option<&str>) -> String {
    branch.map_or("a detached HEAD".to_string(), |b| format!("branch {b}"))
}

/// `command` on item `id` refused in a checkout on `branch`; `checkout` has
/// the item's branch, if one does.
pub fn elsewhere(
    command: &str,
    id: &str,
    branch: Option<&str>,
    checkout: Option<&Path>,
) -> Refused {
    let there = match checkout {
        Some(path) => format!(
            "Run it in {}, which has branch {id} checked out.",
            path.display()
        ),
        None => {
            format!("Run it there, or `git switch {id}` here if no other checkout has that branch.")
        }
    };
    Refused::then(
        format!(
            "`atelier {command} {id}` runs in the checkout on branch {id}, where its implementer works, and this checkout is on {}. Nothing changed.\n",
            place(branch)
        ),
        there,
    )
}

/// A mission's action refused for `refusal`.
pub fn mission_refused(action: Action, id: &str, refusal: &Refusal) -> String {
    match refusal {
        Refusal::FromMission { status, .. } => {
            let (_, from, _) = on_mission(action);
            let from: Vec<&str> = from.iter().map(|s| s.name()).collect();
            let then = match status {
                MissionStatus::Draft if action == Action::MergeMission => "Its record is an old `draft`: run `atelier submit` here, which writes it open, and start its two plan reviews.\n".to_string(),
                MissionStatus::Draft => "Its record is an old `draft`, which is proposed: its plan reaches the base once two plan reviews approve it and its branch merges.\n".to_string(),
                MissionStatus::Dropped if matches!(action, Action::SubmitMission | Action::MergeMission) => "A plan dropped on its branch is not merged: push the branch and close its pull request, if it has one.\n".to_string(),
                _ => "Nothing is left to do on it.\n".into(),
            };
            format!(
                "Mission {id} is {}, and `atelier {}` runs on a mission that is {}. Nothing changed.\n{then}",
                status.name(),
                row(action).command,
                from.join(" or ")
            )
        }
        Refusal::NotHolder { holder, .. } => {
            let by = holder
                .as_ref()
                .map_or(String::new(), |t| format!(", last {t}"));
            format!(
                "`atelier {}` on mission {id}'s branch is a planner's, and you have not planned it{by}. Nothing changed.\nTo take the plan over, run `atelier submit` here, which makes you one of its planners.\n",
                row(action).command
            )
        }
        Refusal::Unmet(unmet) => format!(
            "`{}` refused; nothing changed.\n{}",
            command(action, id),
            // No mission action words its goal by an item's status.
            needs(action, Status::Open, id, unmet)
        ),
        Refusal::Role(_) | Refusal::From { .. } | Refusal::Record(_) => {
            unreachable!("a mission's action is refused only for its status, planner or conditions")
        }
    }
}

pub fn verdict_name(verdict: Verdict) -> &'static str {
    match verdict {
        Verdict::Approve => "approved",
        Verdict::Conditional => "conditionally approved",
        Verdict::Changes => "changes requested",
    }
}

pub fn unreadable(path: &str) -> String {
    format!("Written so, `## Decisions` in {path} would not read back as asked, so nothing was written. Look there for a code fence that is not closed")
}

pub fn short(commit: &str) -> &str {
    commit.get(..7).unwrap_or(commit)
}

/// The first five of `names`, and how many more.
pub fn some(names: &[String]) -> String {
    let mut text = names.iter().take(5).cloned().collect::<Vec<_>>().join(", ");
    if names.len() > 5 {
        text += &format!(" and {} more", names.len() - 5);
    }
    text
}

/// `drop` of agreed mission `id`, written on `branch`: the stop counts once
/// that branch merges.
pub fn dropped_mission(id: &str, branch: &str, reason: &str) -> String {
    format!(
        "Dropped mission {id}: {reason}\nIt stops nothing until it is published: once {branch} merges, `start` and a take-over of its items, and the merge of any of them, are refused in every clone that has fetched. Until then `status` and `show` say the stop is not published.\n"
    )
}

/// `drop` of mission `id`'s proposed plan, written on its branch `branch`,
/// which is pushed to `remote` where one is configured.
pub fn dropped_plan(id: &str, branch: &str, reason: &str, remote: Option<&str>) -> String {
    let publish = match remote {
        Some(remote) => format!(
            "It stops nothing until it is published: commit it, push the branch (`git push {remote} {branch}`) and close its pull request (`gh pr close {branch}`). Its branch is never merged."
        ),
        None => "It stops nothing until it is committed. Its branch is never merged.".into(),
    };
    format!("Dropped the proposed plan of mission {id}: {reason}\n{publish}\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_reviewers_task_names_the_checkout_as_one_shell_word() {
        let task = |at| {
            start_reviewer("demo-ab12", at)
                .lines()
                .nth(1)
                .unwrap()
                .to_string()
        };
        assert_eq!(
            task(Some(Path::new("/src/my repo"))),
            "  In '/src/my repo', run atelier review demo-ab12 and follow what it prints."
        );
        assert_eq!(
            task(None),
            "  In a checkout of demo-ab12's branch, run atelier review demo-ab12 and follow what it prints."
        );
    }

    #[test]
    fn a_handoff_says_to_start_the_thread_unasked_and_holds_no_backtick() {
        let tasks = ["Run atelier review demo-ab12 and follow what it prints.".to_string()];
        let line = handoff("A reviewer", &tasks, "Then wait.");
        let first = line.lines().next().unwrap();
        // A thread waits for its user's or its lead's word to start
        // another unless told the start is its own job, in its task.
        for said in [
            "starting it is your job: it is part of the task you were given",
            "even as another thread's child or subagent, and nobody else will start it",
            "start one yourself now, without waiting to be asked",
        ] {
            assert!(first.contains(said), "{first}");
        }
        // True under either harness.
        assert!(first.contains("Under Codex a subagent you start is one"));
        assert!(first.contains("under Claude Code a subagent runs as your thread"));
        assert!(!first.contains('`'), "{first}");
        assert!(!line.lines().nth(1).unwrap().contains('`'));
    }
}
