//! The JSON each route returns (docs/architecture/desk.md, Responses).
//! The app's TypeScript types in `desk/src/api/` were generated from these
//! with `ts-rs` until atelier-dmqp. The Bun Desk service
//! (`ts/packages/desk`) owns them now, and this crate goes with the Rust
//! workspace (atelier-zsqd).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// `GET /api/repos`.
#[derive(Debug, Clone, Serialize, TS)]
pub struct ReposResponse {
    pub repos: Vec<RepoSummary>,
    /// The commit the server was built from (`crate::BUILT_FROM`).
    pub built_from: String,
    /// The name the human acts under (the configuration's `caller`), so a
    /// page can tell the steps the human recorded.
    pub caller: String,
}

/// `GET /api/embed`: what the app needs to talk to a page that frames it.
#[derive(Debug, Clone, Serialize, TS)]
pub struct EmbedResponse {
    /// The origins that may frame the Desk, from the configuration's
    /// `embed_origins`: the app posts to and reads from these only.
    pub origins: Vec<String>,
}

/// One repository and its counts, or why it cannot be read: then `error`
/// is set and the rest is empty.
#[derive(Debug, Clone, Default, Serialize, TS)]
pub struct RepoSummary {
    pub name: String,
    pub path: String,
    /// Its `origin` remote as `host/path`, lower case, with no scheme,
    /// user, port or `.git`, as T3 Code names a project's repository
    /// (`github.com/spadaval/atelier`); `null` without an `origin`, or for
    /// one with no host, such as a local path.
    pub identity: Option<String>,
    pub base: Option<String>,
    pub base_tip: Option<String>,
    /// Agreed missions with a started item.
    pub in_progress: usize,
    /// Missions proposed: open on a branch that has not merged.
    pub proposed: usize,
    /// Open items labelled needs-human, as `list --needs-human` lists them.
    pub waiting: usize,
    pub error: Option<String>,
    pub fetched: FetchMark,
}

/// When the Desk last fetched a repository's remote, so a page can say how
/// fresh what it read from remote-tracking branches is.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
pub struct FetchMark {
    /// The remote fetched: the forge's, else `origin`; `null` when the
    /// repository has neither, and nothing is fetched.
    pub remote: Option<String>,
    /// When it was last fetched, by the Desk or anything else, from the
    /// clone's `FETCH_HEAD`; `null` when never.
    pub at: Option<String>,
    /// Why the Desk's last fetch failed.
    pub error: Option<String>,
    /// How often the Desk fetches, in seconds; `0` when it does not.
    pub every_seconds: u32,
}

/// `GET /api/repos/{repo}/missions`.
#[derive(Debug, Clone, Serialize, TS)]
pub struct MissionsResponse {
    /// The base's tip it was read at.
    pub commit: String,
    pub missions: Vec<MissionRow>,
    /// The open items in no mission (finished ones with `?done=true`).
    pub loose: usize,
    pub fetched: FetchMark,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct MissionRow {
    pub id: String,
    pub title: String,
    /// As its record that counts stores it.
    pub status: MissionStatus,
    /// Where it stands, as the human is shown it.
    pub state: MissionState,
    pub labels: Vec<String>,
    pub lead: Option<String>,
    pub created_at: String,
    pub in_progress: bool,
    /// Its items per status, in the order of the lifecycle; a status with
    /// none is left out.
    pub counts: Vec<StatusCount>,
    /// Its open items labelled needs-human.
    pub waiting: Vec<String>,
    /// The ref its record was read from: a branch, or `<remote>/<branch>`;
    /// `null` for the base.
    pub branch: Option<String>,
}

/// Where a mission stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum MissionState {
    /// Open on a branch that has not merged: its plan is under review.
    Proposed,
    /// Agreed: on the base and open.
    Open,
    /// A stop is written and not published yet: a plan dropped on its
    /// branch whose pull request is still open, or an open mission
    /// dropped on a branch that has not merged.
    StopPending,
    /// Dropped, and the stop is published.
    Stopped,
    Done,
}

/// A pull request on the forge, as `gh pr list` gives it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct PrMark {
    pub number: u32,
    pub url: String,
    /// `OPEN`, `CLOSED` or `MERGED`.
    pub state: String,
}

/// The verdicts of a plan's current round of review.
#[derive(Debug, Clone, Serialize, TS)]
pub struct RoundMark {
    pub round: u32,
    pub reviews: Vec<RoundReview>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct RoundReview {
    pub name: String,
    pub reviewer: Option<String>,
    pub model: Option<String>,
    /// `null` while the review is not finished.
    pub verdict: Option<Verdict>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct ReadyMark {
    pub by: String,
    pub at: String,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct StatusCount {
    pub status: Status,
    pub count: usize,
}

/// `GET /api/repos/{repo}/missions/{id}`.
#[derive(Debug, Clone, Serialize, TS)]
pub struct MissionPage {
    pub commit: String,
    pub mission: MissionRow,
    /// Why, Outcome, Success criteria, Scope, Authority and Result, those
    /// it has.
    pub sections: Vec<Section>,
    pub dropped: Option<String>,
    /// The commit its record and documents were read at: the base's tip,
    /// or the tip of the branch it was read from.
    pub read_at: String,
    /// For a proposed plan, or one stopped on its branch, the pull request
    /// of its branch, where there is one.
    pub pull_request: Option<PrMark>,
    /// The verdicts of its plan's current round, where it has reviews.
    pub round: Option<RoundMark>,
    /// For a stop not yet published, the branch that holds it.
    pub stop_on: Option<String>,
    /// Whether the Desk can stop it from this page: a proposed plan on the
    /// forge's remote.
    pub can_stop: bool,
    /// For an open mission, the commands that stop it, run in a checkout
    /// of the repository (atelier-yclc moves this into the Desk).
    pub stop_commands: Vec<String>,
    pub documents: Vec<Document>,
    pub items: Vec<ItemRow>,
    pub plan_reviews: Vec<Review>,
    /// Each unmerged change to its plan, with where its review stands for
    /// the merge: the branch that proposes it, or, once it is agreed, each
    /// branch that amends it.
    pub plan_changes: Vec<PlanStanding>,
    /// Its lead, the reviewers of its plan reviews, and every agent of
    /// each of its items, naming the item.
    pub threads: Vec<Agent>,
    pub t3: T3State,
    pub fetched: FetchMark,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct Section {
    pub heading: String,
    pub markdown: String,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct Document {
    /// From the repository's root, for `/doc?path=`.
    pub path: String,
    pub title: String,
}

/// An item in a mission, in the inbox, or at the top of its own page.
#[derive(Debug, Clone, Serialize, TS)]
pub struct ItemRow {
    pub id: String,
    pub title: String,
    pub status: Status,
    /// What an approved item still needs to discharge its conditions.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub approval_note: Option<String>,
    pub priority: Priority,
    pub labels: Vec<String>,
    pub needs_human: bool,
    pub startable: bool,
    pub blockers: Vec<Blocker>,
    /// Its blockers that are not done.
    pub waiting_on: Vec<String>,
    pub holder: Option<String>,
    /// Who holds this round's review, while it is in review.
    pub reviewer: Option<String>,
    /// For an open item, why it cannot start now.
    pub cannot_start: Vec<String>,
    /// For a started item, what its holder's next action still lacks.
    pub needs: Vec<String>,
    pub branch: Option<BranchMark>,
    pub report_written: bool,
    pub dropped: Option<String>,
    pub approved_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct Blocker {
    pub id: String,
    /// `null` when no such item is found.
    pub status: Option<Status>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct BranchMark {
    pub merged: bool,
    /// The ref read: the branch, or `<remote>/<branch>`.
    pub name: String,
}

/// A question asked on an item before `escalate` was removed, and its
/// answer once given: shown, never asked or answered now.
#[derive(Debug, Clone, Serialize, TS)]
pub struct Question {
    pub item: String,
    pub question: String,
    pub finding: Option<String>,
    pub answer: Option<AnswerMark>,
    pub outcome: Option<Outcome>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct AnswerMark {
    pub by: String,
    pub text: String,
}

/// A review of an item, or of a mission's plan.
#[derive(Debug, Clone, Serialize, TS)]
pub struct Review {
    pub name: String,
    pub round: u32,
    pub commit: String,
    pub reviewers: Vec<String>,
    pub model: Option<String>,
    pub verdict: Option<Verdict>,
    pub created_at: String,
    pub findings: Vec<FindingRow>,
    /// Plan paths changed since review, or branch paths changed since the
    /// item's effective approval, excluding clean base merges and its own
    /// records. Null when inapplicable or the comparison is unavailable.
    pub changed_since: Option<Vec<String>>,
    /// Paths without a clean merge baseline in an item comparison.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub comparison_conflicts: Option<Vec<String>>,
    /// Why the approving item review could not be compared.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub comparison_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct FindingRow {
    pub name: String,
    pub title: String,
    pub recommendation: Recommendation,
    pub was: Option<String>,
    pub now: Option<Now>,
    pub decided: Option<Outcome>,
    pub settlement: Option<Settlement>,
    pub text: Option<String>,
    /// A fix-now finding nothing has closed: no later round, no fix its
    /// merge accepted, and, in a plan review, no answer of the planner's.
    pub open: bool,
    /// The fix commit accepted at merge under a conditional approval.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub discharged_in: Option<String>,
    /// In a plan review, the planner's answer to it, which closes it.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub answer: Option<PlanAnswer>,
    pub deferred: bool,
}

/// A planner's answer to a fix-now finding of a plan review, as the
/// mission's `## Plan responses` holds it (`atelier respond`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PlanAnswer {
    /// The plan was changed, in this commit.
    Fixed { commit: String },
    /// The plan was not changed, and why.
    Declined { reason: String },
}

/// Where the review of one change to a mission's plan stands for its
/// merge, as `atelier merge` judges it: a proposed plan needs two
/// independent verdicts on its first round, an amendment of an agreed
/// plan one, and each needs the planner's answer to every fix-now finding
/// of that round. A later round advises and changes none of it.
#[derive(Debug, Clone, Serialize, TS)]
pub struct PlanStanding {
    /// The ref the change was read from: the branch, or
    /// `<remote>/<branch>`.
    pub branch: String,
    /// Whether it amends an agreed mission, rather than proposes one.
    pub amendment: bool,
    /// The round its merge is judged on: a proposal's first, an
    /// amendment's own.
    pub round: u32,
    /// That round's reviews, each with whether its verdict counts.
    pub reviews: Vec<StandingReview>,
    /// How many of them count, and how many the merge needs.
    pub counted: usize,
    pub required: usize,
    /// How many of that round's fix-now findings the planner answered
    /// `fixed in <commit>`.
    pub fixed: usize,
    /// Those the planner declined, each with the reason.
    pub declined: Vec<DeclinedFinding>,
    /// Those with no answer yet, which hold the merge.
    pub unanswered: Vec<FindingMark>,
    /// What of the plan changed since the first review that counts. It
    /// needs no new review.
    pub changed: Vec<String>,
    /// Whether `merge` would find its reviews and answers complete. CI
    /// and the merge checks are judged by `merge` alone.
    pub ready: bool,
    /// Why `merge` refuses the change where it is, whatever its reviews
    /// and answers: it is on an item's branch, which changes no plan.
    /// `ready` is then false.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub refused: Option<String>,
}

/// A review of the round a plan change's merge is judged on.
#[derive(Debug, Clone, Serialize, TS)]
pub struct StandingReview {
    pub name: String,
    pub reviewer: Option<String>,
    pub verdict: Option<Verdict>,
    /// Why its verdict does not count toward the merge; `null` when it
    /// does.
    pub not_counted: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct FindingMark {
    pub name: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct DeclinedFinding {
    pub name: String,
    pub title: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Settlement {
    Taken { item: String, by: String },
    Dropped { by: String, reason: String },
}

/// `GET /api/repos/{repo}/doc?path=&at=`.
#[derive(Debug, Clone, Serialize, TS)]
pub struct DocResponse {
    pub commit: String,
    pub path: String,
    pub markdown: String,
}

/// `GET /api/repos/{repo}/items/{id}`.
#[derive(Debug, Clone, Serialize, TS)]
pub struct ItemPage {
    pub commit: String,
    pub row: ItemRow,
    pub mission: Option<String>,
    pub blocked_by: Vec<String>,
    pub implementers: Vec<String>,
    pub ready: Option<ReadyMark>,
    pub trivial: Option<String>,
    pub caused_by: Option<String>,
    pub created_at: String,
    pub read_from: ReadFrom,
    pub body: String,
    pub goal: Option<String>,
    pub scope: Option<String>,
    pub report: Option<String>,
    pub done_when: Vec<DoneWhen>,
    /// Its Decisions section, from before `escalate` was removed.
    pub decisions: Vec<Question>,
    pub responses: Vec<ResponseLine>,
    pub reviews: Vec<Review>,
    /// For a done item, its deferred findings nobody has settled, by name.
    pub unsettled: Vec<String>,
    /// Its implementers, the reviewers of its reviews and the deciders of
    /// its answers.
    pub threads: Vec<Agent>,
    pub t3: T3State,
    pub fetched: FetchMark,
    /// The pull request of its branch, where the forge's last list has
    /// one; `null` for an item with no branch or none found.
    pub pull_request: Option<PrMark>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct DoneWhen {
    pub ticked: bool,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ResponseLine {
    Fixed { finding: String, commit: String },
    Rebutted { finding: String, fact: String },
    NotBuilt { finding: String, reason: String },
}

/// `GET /api/inbox`.
#[derive(Debug, Clone, Serialize, TS)]
pub struct InboxResponse {
    pub repos: Vec<InboxRepo>,
    pub t3: T3State,
    /// Plans proposed and merged lately, newest first, in every
    /// repository.
    pub news: Vec<NewsEvent>,
}

/// A plan proposed, or merged, as the Desk saw it on its fetch timer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct NewsEvent {
    pub repo: String,
    pub mission: String,
    pub title: String,
    pub kind: NewsKind,
    /// When the Desk saw it.
    pub at: String,
    /// The mission's page.
    pub link: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum NewsKind {
    Proposed,
    Merged,
}

#[derive(Debug, Clone, Default, Serialize, TS)]
pub struct InboxRepo {
    pub repo: String,
    pub commit: Option<String>,
    pub error: Option<String>,
    /// As `list --needs-human` groups them: by mission, then those in none.
    pub needs_human: Vec<NeedsHuman>,
    /// Plans under review, which they may stop.
    pub proposed: Vec<MissionRow>,
    pub fetched: FetchMark,
    /// T3 Code's live threads waiting on a person that hold something in
    /// this repository's records, with only those holds.
    pub threads: Vec<LiveThread>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct NeedsHuman {
    pub mission: Option<String>,
    pub mission_title: Option<String>,
    pub items: Vec<ItemRow>,
}

/// An identity a record names, in one role, and the live thread it is
/// when T3 Code lists it as one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct Agent {
    /// Whole, as the record holds it.
    pub identity: String,
    pub role: Role,
    /// On a mission's page, the item it is on; `null` for the mission's
    /// own lead and plan reviewers, and on an item's page.
    pub item: Option<String>,
    /// `null` when the identity is no live thread of T3 Code's, or T3
    /// Code has not been reached: then the page shows the identity as
    /// text.
    pub thread: Option<ThreadMark>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct ThreadMark {
    pub title: String,
    pub status: String,
    pub provider: String,
    pub model: String,
    pub link: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Planner,
    Implementer,
    Reviewer,
    Lead,
    Decider,
}

/// Whether T3 Code's threads could be read. Threads come from the last
/// list read, which is `age_seconds` old.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
pub struct T3State {
    /// Whether the last poll read T3 Code's thread list.
    pub reachable: bool,
    /// The age of the list served; `null` when none has been read.
    pub age_seconds: Option<u32>,
    /// Why the last poll failed, or that T3 Code is not configured.
    pub error: Option<String>,
}

/// `GET /api/thread?id=<identity>`: any thread T3 Code knows, live or
/// ended.
#[derive(Debug, Clone, Serialize, TS)]
pub struct ThreadInfo {
    pub id: String,
    pub title: String,
    /// T3 Code's status for it, such as `running`, `waiting` or `completed`.
    pub status: String,
    pub updated_at: String,
    /// The thread that started it.
    pub parent: Option<String>,
    pub model: Option<String>,
    /// Whether T3 Code's last poll listed it as live.
    pub live: bool,
    /// With `full=1`: when its latest run started, else when it was made.
    pub started_at: Option<String>,
    /// With `full=1`: its latest tool call or message, in one line of at
    /// most 160 characters.
    pub last_line: Option<String>,
    /// How many requests of the human, such as approvals, T3 Code has
    /// pending on it, whatever its status: `pendingRequestCount` of
    /// `t3_thread_read`, 0 where T3 Code omits it. `null` when the answer
    /// came from T3 Code's thread list, which does not give it; a full
    /// read always reads the thread.
    pub pending_requests: Option<u32>,
}

/// `GET /api/sidebar`: every open mission in every repository, with the
/// threads at work on each, for a host's sidebar.
#[derive(Debug, Clone, Serialize, TS)]
pub struct SidebarResponse {
    pub repos: Vec<SideRepo>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct SideRepo {
    pub repo: String,
    pub missions: Vec<SideMission>,
    /// Why the repository could not be read; absent when it could.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct SideMission {
    pub id: String,
    pub title: String,
    pub state: SideState,
    /// Its items that are done, and all of them.
    pub done: usize,
    pub total: usize,
    /// What waits on the human in it: its waiting items, and the threads
    /// at work on it that T3 Code shows waiting.
    pub waiting: usize,
    /// The threads on the mission itself: its lead, planners and plan
    /// reviewers.
    pub threads: Vec<SideThread>,
    pub items: Vec<SideItem>,
}

/// Where a mission in the sidebar stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum SideState {
    /// Agreed, with an item started.
    InProgress,
    /// Agreed, with nothing started.
    Agreed,
    /// Its plan is on its branch, not yet agreed.
    Proposed,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct SideItem {
    pub id: String,
    pub title: String,
    pub status: Status,
    /// Its implementers and reviewers.
    pub threads: Vec<SideThread>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct SideThread {
    pub identity: String,
    pub role: Role,
}

/// `GET /api/launch?repo=`: what can start now in one repository, what
/// waits on the human there, and what is in motion, for a host's project
/// strip.
#[derive(Debug, Clone, Serialize, TS)]
pub struct LaunchResponse {
    /// Up to five open items that can start now and need no human.
    pub ready: Vec<LaunchReady>,
    /// How many things wait on the human: needs-human items, proposed
    /// plans and waiting threads.
    pub waiting: usize,
    /// The live threads that hold work here and wait on a person.
    pub threads_waiting: Vec<WaitingThread>,
    /// The top three things waiting on the human: proposed plans first,
    /// then needs-human items by priority.
    pub waiting_items: Vec<WaitingRecord>,
    /// Every started item, those with a live thread first, then the most
    /// recently moved.
    pub in_motion: Vec<InMotion>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct LaunchReady {
    pub id: String,
    pub title: String,
    pub priority: Priority,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct WaitingThread {
    pub identity: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct WaitingRecord {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct InMotion {
    pub id: String,
    pub title: String,
    /// `building`, `in review <round>`, `changes requested` or `approved`
    /// with the open-condition note when present.
    /// The round counts the item's submits in the last 60 days of commit
    /// subjects.
    pub stage: String,
    /// Seconds since its latest step in the commit subjects, else since its
    /// branch's last commit.
    pub age_seconds: Option<i64>,
    /// Its reviewer while it is in review, else its implementer.
    pub holder: Option<MotionHolder>,
    /// Whether its holder is a live thread in T3 Code.
    pub live: bool,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct MotionHolder {
    pub identity: String,
    /// Its title in T3 Code, live or ended; `null` where T3 Code does not
    /// know it.
    pub title: Option<String>,
}

/// `GET /api/repos/{repo}/missions/{id}/history`: the actions on a mission
/// and its items, as `atelier log <id>` finds them in the records.
#[derive(Debug, Clone, Serialize, TS)]
pub struct MissionHistoryResponse {
    /// The base's tip it was read at.
    pub commit: String,
    /// Oldest first.
    pub actions: Vec<MissionAction>,
    /// The versions of those records that do not read, which the history
    /// passed over.
    pub passed_over: Vec<PassedOverVersion>,
    pub fetched: FetchMark,
}

/// One action, found in one commit.
#[derive(Debug, Clone, Serialize, TS)]
pub struct MissionAction {
    /// The commit's committer time, as RFC 3339 in UTC.
    pub timestamp: String,
    /// The commit, as Git abbreviates it.
    pub commit: String,
    /// The mission, or the item of it, the action is on.
    pub id: String,
    /// Its name as `atelier log` prints it, such as `plan`, `plan-merge` or
    /// `merge` (docs/design.md, The log).
    pub action: String,
    pub thread: Option<String>,
    /// What changed, in the parts `atelier log` shows.
    pub detail: Vec<String>,
    /// Each rule its commit passed, as `<rule>: <reason>`.
    pub skips: Vec<String>,
    /// The thread that passed them, where the commit names it.
    pub skipped_by: Option<String>,
}

/// A version of a record that does not read.
#[derive(Debug, Clone, Serialize, TS)]
pub struct PassedOverVersion {
    pub timestamp: String,
    pub commit: String,
    pub id: String,
    pub path: String,
    pub problem: String,
}

/// `GET /api/history?repo=&days=&ids=`: the records' steps, read from
/// commit subjects, newest first.
#[derive(Debug, Clone, Serialize, TS)]
pub struct HistoryResponse {
    pub repo: String,
    pub events: Vec<HistoryEvent>,
}

/// One step in the records' history, as a commit's subject names it.
#[derive(Debug, Clone, Serialize, TS)]
pub struct HistoryEvent {
    pub commit: String,
    /// The commit's committer time, as RFC 3339.
    pub at: String,
    pub kind: EventKind,
    pub id: String,
    /// Whether the repository holds the ID as an item or a mission; `null`
    /// where it holds neither.
    pub record: Option<HoldKind>,
    /// The record's title, where the repository holds the ID.
    pub title: Option<String>,
    /// A review's round, for `plan_review` and `review`.
    pub round: Option<u32>,
    /// A review's verdict as the subject words it, such as `approved` or
    /// `changes requested`.
    pub verdict: Option<String>,
    pub subject: String,
}

/// What a commit subject says happened.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum EventKind {
    /// `Plan mission <id>`.
    Planned,
    /// `Review the plan of <id>, round <n>: <verdict>`.
    PlanReview,
    /// `Start <id>`.
    Started,
    /// `Submit <id> for review`.
    Submitted,
    /// `Review <id>, round <n>: <verdict>`.
    Review,
    /// `Merge <id>: ...`, or `Merge <remote>/<id>`.
    Merged,
    /// `Ready <id>, ...`: one per ID named.
    Readied,
    /// `Close <id>...`.
    Closed,
    /// `Drop <id>`.
    Dropped,
    /// `Lead <id>`.
    Led,
}

/// `GET /api/checks?repo=&pr=`: CI on a pull request, as the forge gives it.
#[derive(Debug, Clone, Serialize, TS)]
pub struct ChecksResponse {
    pub state: ChecksState,
    pub checks: Vec<CheckRun>,
}

/// CI on a pull request, in a word.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ChecksState {
    /// Every check succeeded, was skipped or was neutral.
    Passing,
    /// A check failed, errored, was cancelled, timed out or needs action.
    Failing,
    /// A check has not finished.
    Pending,
    /// The pull request has no checks.
    None,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct CheckRun {
    pub name: String,
    /// Its conclusion as GitHub words it, such as `SUCCESS`, `FAILURE` or
    /// `SKIPPED`, or its status while it runs.
    pub state: String,
}

/// `GET /api/roadmap?repo=`: the items in no mission, for the project
/// home's Now, Next and Later.
#[derive(Debug, Clone, Serialize, TS)]
pub struct RoadmapResponse {
    pub repo: String,
    /// Every item in no mission that is not done or dropped.
    pub loose: Vec<ItemRow>,
}

/// `GET /api/threads`.
#[derive(Debug, Clone, Serialize, TS)]
pub struct ThreadsResponse {
    pub t3: T3State,
    pub threads: Vec<LiveThread>,
}

/// One of T3 Code's live, unsettled threads.
#[derive(Debug, Clone, Serialize, TS)]
pub struct LiveThread {
    /// T3 Code's `threadId`, the identity records hold.
    pub id: String,
    pub title: String,
    pub status: String,
    pub provider: String,
    pub model: String,
    pub parent: Option<String>,
    pub pull_requests: Vec<PullRequest>,
    pub link: Option<String>,
    pub updated_at: String,
    /// What its identity holds in the records of every repository served.
    pub holds: Vec<Hold>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct PullRequest {
    pub repository: String,
    pub number: u32,
    pub url: String,
    pub state: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct Hold {
    pub repo: String,
    pub kind: HoldKind,
    pub id: String,
    pub role: Role,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum HoldKind {
    Item,
    Mission,
}

/// `GET /api/records/{id}`: what an ID names, in the first repository
/// served that holds it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct RecordName {
    pub repo: String,
    pub kind: HoldKind,
    pub id: String,
    pub title: String,
    pub status: RecordStatus,
}

/// A record's status as it stores it: an item's, or a mission's.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(untagged)]
pub enum RecordStatus {
    Item(Status),
    Mission(MissionStatus),
}

/// `GET /api/ties?thread=<identity>`: every record that names a thread
/// identity, in every repository served.
#[derive(Debug, Clone, Serialize, TS)]
pub struct TiesResponse {
    /// The identity asked about, whole.
    pub thread: String,
    pub ties: Vec<Tie>,
}

/// One record that names the identity, and in which role.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct Tie {
    pub repo: String,
    pub kind: HoldKind,
    pub id: String,
    pub title: String,
    pub status: RecordStatus,
    pub role: Role,
    /// Whether the identity works on the record now: the last implementer
    /// of a started item; the holder of a review of an item's or a plan's
    /// open round; the lead or a planner of a mission not done or dropped.
    pub current: bool,
}

/// `POST /api/action`, sent with the header `x-atelier-desk: 1`.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum ActionRequest {
    /// Stops a proposed plan: `atelier drop <id> --reason <reason>` on its
    /// branch, committed, pushed, and its pull request closed.
    Stop(StopAction),
}

#[derive(Debug, Clone, Deserialize, TS)]
#[serde(deny_unknown_fields)]
pub struct StopAction {
    pub repo: String,
    pub id: String,
    /// Why, on one line.
    pub reason: String,
}

/// What an action did, or why it was refused, as the core's function gave it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "result", rename_all = "snake_case")]
pub enum ActionResponse {
    Done {
        text: String,
        paths: Vec<String>,
        /// The commit the action made.
        commit: Option<String>,
    },
    Refused {
        /// The rules it broke, one line each; empty when no rule refused
        /// it.
        rules: Vec<String>,
        text: String,
        /// The way out, where the function names one.
        next: Option<String>,
    },
}

/// `POST /api/sessions`, sent with the header `x-atelier-desk: 1`: start a
/// planning session for `mission` as a new T3 Code thread.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(deny_unknown_fields)]
pub struct SessionRequest {
    pub repo: String,
    pub mission: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "result", rename_all = "snake_case")]
pub enum SessionResponse {
    /// The thread T3 Code started.
    Started {
        thread_id: String,
        /// Its address in T3 Code's web app, when T3 Code gives one.
        link: Option<String>,
        /// The T3 project it runs in.
        project_id: String,
    },
    /// Nothing was started, and why.
    Refused { text: String },
}

/// `GET /api/proposed`: what is proposed in every repository.
#[derive(Debug, Clone, Serialize, TS)]
pub struct ProposedResponse {
    pub repos: Vec<ProposedRepo>,
}

#[derive(Debug, Clone, Default, Serialize, TS)]
pub struct ProposedRepo {
    pub repo: String,
    pub commit: Option<String>,
    pub error: Option<String>,
    pub fetched: FetchMark,
    /// Missions proposed, each read from its branch.
    pub plans: Vec<ProposedPlan>,
    /// Record changes on branches not merged, by branch, other than a
    /// proposed plan's own branch and a started item's.
    pub changes: Vec<RecordChanges>,
}

/// One change to a mission's plan on a branch not merged: the plan of a
/// mission not yet agreed, or an amendment of an agreed one.
#[derive(Debug, Clone, Serialize, TS)]
pub struct ProposedPlan {
    pub mission: MissionRow,
    /// An unmerged branch changes the plan of an agreed mission, rather
    /// than proposes one: `merge`'s rule, so a backlog branch amends as
    /// the mission's own branch does, and a branch that changes none of
    /// the plan does not.
    pub amends: bool,
    /// The pull request of the branch the change is on.
    pub pull_request: Option<PrMark>,
    /// The verdicts of its latest round of plan review, as the branch
    /// holds them.
    pub round: Option<RoundMark>,
    /// Where its review stands for the merge; `null` for an old `draft`
    /// on the base, which no branch proposes.
    pub standing: Option<PlanStanding>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct RecordChanges {
    /// The ref read: the branch, or `<remote>/<branch>`.
    pub branch: String,
    pub pull_request: Option<PrMark>,
    pub records: Vec<ChangedRecord>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct ChangedRecord {
    pub kind: HoldKind,
    pub id: String,
    pub title: String,
    pub change: Change,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum Change {
    /// The base has no such record.
    Added,
    Changed,
    /// Changed to dropped.
    Dropped,
    Removed,
}

/// `GET /api/motion`: work in motion in every repository.
#[derive(Debug, Clone, Serialize, TS)]
pub struct MotionResponse {
    pub repos: Vec<MotionRepo>,
    pub t3: T3State,
}

#[derive(Debug, Clone, Default, Serialize, TS)]
pub struct MotionRepo {
    pub repo: String,
    pub commit: Option<String>,
    pub error: Option<String>,
    pub fetched: FetchMark,
    /// Each started item, its record read from its branch.
    pub items: Vec<MotionItem>,
    /// Each agreed mission with a started item.
    pub missions: Vec<MotionMission>,
    /// Up to five open items that can start now, highest priority first.
    pub ready: Vec<ItemRow>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct MotionItem {
    pub id: String,
    pub title: String,
    pub status: Status,
    /// What an approved item still needs to discharge its conditions.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub approval_note: Option<String>,
    pub mission: Option<String>,
    /// The ref its record was read from.
    pub branch: Option<String>,
    /// The thread that holds it, with its live thread where T3 Code lists
    /// one.
    pub holder: Option<Agent>,
    /// Who holds its review, while it is in review.
    pub reviewer: Option<Agent>,
    /// When its branch last had a commit, as RFC 3339.
    pub changed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct MotionMission {
    pub mission: MissionRow,
    pub lead: Option<Agent>,
}

/// `GET /api/disputed`: what `atelier list --disputed` gives, in every
/// repository.
#[derive(Debug, Clone, Serialize, TS)]
pub struct DisputedResponse {
    pub repos: Vec<DisputedRepo>,
    pub t3: T3State,
}

#[derive(Debug, Clone, Default, Serialize, TS)]
pub struct DisputedRepo {
    pub repo: String,
    pub commit: Option<String>,
    pub error: Option<String>,
    pub fetched: FetchMark,
    pub rebuttals: Vec<RebuttalRow>,
    pub plans: Vec<SplitRoundRow>,
    /// Each plan-review finding its planner declined.
    pub declined: Vec<DeclinedRow>,
}

/// A fix-now finding of a plan review that the planner answered
/// `declined`, with the reason: the plan merged, or will, without the
/// change the reviewer asked for.
#[derive(Debug, Clone, Serialize, TS)]
pub struct DeclinedRow {
    pub mission: String,
    pub finding: String,
    pub title: String,
    pub reason: String,
    /// The reviewer who raised it.
    pub raised_by: Option<Side>,
    /// The planner who last planned the mission.
    pub planner: Option<Side>,
}

/// A finding its implementer rebutted, and what the next round made of it.
#[derive(Debug, Clone, Serialize, TS)]
pub struct RebuttalRow {
    pub item: String,
    pub mission: Option<String>,
    pub finding: String,
    pub title: String,
    pub fact: String,
    /// The implementer who rebutted it.
    pub implementer: Option<Side>,
    /// The reviewer who raised it.
    pub raised_by: Option<Side>,
    /// Each later finding that carries it, judged; empty while none has.
    pub judged: Vec<JudgedRow>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct JudgedRow {
    pub finding: String,
    /// `kept`, `withdrawn`, `fixed`, `lowered to defer`, `lowered to no
    /// action`, or `decided: defer` or `decided: no action`.
    pub judged: String,
    pub reviewer: Option<Side>,
}

/// A round of a plan's review whose reviewers gave different verdicts.
#[derive(Debug, Clone, Serialize, TS)]
pub struct SplitRoundRow {
    pub mission: String,
    pub round: u32,
    pub reviews: Vec<SplitReview>,
}

#[derive(Debug, Clone, Serialize, TS)]
pub struct SplitReview {
    pub name: String,
    pub reviewer: Option<Side>,
    pub verdict: Verdict,
}

/// One side of a disagreement: a thread, with the model its review
/// records or T3 Code gives for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
pub struct Side {
    pub identity: String,
    /// From the review's `model`, else from T3 Code where it knows the
    /// thread; `null` when neither does.
    pub model: Option<String>,
    /// The provider T3 Code gives for the thread, where it knows it.
    pub provider: Option<String>,
    pub link: Option<String>,
}

/// The body of every response that is not a 200.
#[derive(Debug, Clone, Serialize, TS)]
pub struct ApiError {
    pub error: String,
}

/// A copy of a core enum, named as its records spell it, with the
/// conversion from it, so the app gets a union of its names.
macro_rules! named {
    ($name:ident, $core:path, $($variant:ident),+) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
        #[serde(rename_all = "snake_case")]
        pub enum $name {
            $($variant),+
        }

        impl From<$name> for $core {
            fn from(value: $name) -> Self {
                use $core as Core;
                match value {
                    $($name::$variant => Core::$variant),+
                }
            }
        }

        impl From<$core> for $name {
            fn from(value: $core) -> Self {
                use $core as Core;
                match value {
                    $(Core::$variant => $name::$variant),+
                }
            }
        }
    };
}

named!(
    Status,
    atelier_core::model::Status,
    Open,
    Building,
    InReview,
    ChangesRequested,
    Approved,
    Done,
    Dropped
);
named!(
    MissionStatus,
    atelier_core::model::MissionStatus,
    Open,
    Done,
    Dropped,
    Draft
);
named!(
    Priority,
    atelier_core::model::Priority,
    Critical,
    High,
    Medium,
    Low
);
named!(
    Verdict,
    atelier_core::model::Verdict,
    Approve,
    Conditional,
    Changes
);
named!(
    Recommendation,
    atelier_core::model::Recommendation,
    FixNow,
    Defer,
    NoAction
);
named!(Now, atelier_core::model::Now, Fixed, Withdrawn, Kept);
named!(Outcome, atelier_core::model::Outcome, Defer, NoAction);
named!(ReadFrom, atelier_core::ReadFrom, Base, Branch);

/// Writes the TypeScript type of every response, and of everything they
/// hold, into `dir`, one file per type.
pub fn export_types(dir: &std::path::Path) -> Result<(), ts_rs::ExportError> {
    let config = ts_rs::Config::new().with_out_dir(dir);
    ReposResponse::export_all(&config)?;
    EmbedResponse::export_all(&config)?;
    MissionsResponse::export_all(&config)?;
    MissionPage::export_all(&config)?;
    DocResponse::export_all(&config)?;
    ItemPage::export_all(&config)?;
    InboxResponse::export_all(&config)?;
    ThreadsResponse::export_all(&config)?;
    RecordName::export_all(&config)?;
    TiesResponse::export_all(&config)?;
    ThreadInfo::export_all(&config)?;
    SidebarResponse::export_all(&config)?;
    LaunchResponse::export_all(&config)?;
    HistoryResponse::export_all(&config)?;
    MissionHistoryResponse::export_all(&config)?;
    ChecksResponse::export_all(&config)?;
    RoadmapResponse::export_all(&config)?;
    ProposedResponse::export_all(&config)?;
    MotionResponse::export_all(&config)?;
    DisputedResponse::export_all(&config)?;
    ActionRequest::export_all(&config)?;
    ActionResponse::export_all(&config)?;
    SessionRequest::export_all(&config)?;
    SessionResponse::export_all(&config)?;
    ApiError::export_all(&config)?;
    // ts-rs ends some lines with a space; strip them so the committed files
    // pass `git diff --check`.
    for entry in std::fs::read_dir(dir)? {
        let path = entry?.path();
        let text = std::fs::read_to_string(&path)?;
        let lines: Vec<&str> = text.lines().map(str::trim_end).collect();
        std::fs::write(&path, format!("{}\n", lines.join("\n")))?;
    }
    Ok(())
}
