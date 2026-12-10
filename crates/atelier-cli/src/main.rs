//! The `atelier` command (docs/product.md, Commands).

mod check;
mod cleanup;
mod commands;
mod git;
mod history;
mod merge;
mod output;
mod plan;
mod prune;
mod publish;
mod respond;
mod review;
mod setup;
mod submission;
mod view_output;
mod views;

use atelier_core::model::{Priority, Verdict};
use atelier_core::{identity, Repo, Skip, SKIP_VARIABLE as SKIP};
use clap::builder::NonEmptyStringValueParser;
use clap::{ArgGroup, Parser, Subcommand, ValueEnum};
use commands::Outcome;
use std::io::Write;
use std::path::Path;
use std::process::ExitCode;

/// `ATELIER_SKIP`'s value, if it is set; blank when it is set to nothing
/// but whitespace, which every command refuses.
fn skip_variable() -> Option<String> {
    let value = std::env::var_os(SKIP)?;
    Some(value.to_str().unwrap_or("?").to_string())
}

/// The thread running this command, from the environment.
fn caller() -> atelier_core::model::Thread {
    identity(|name| std::env::var(name).ok())
}

/// The repository of the checkout this command runs in, opened for the
/// calling thread with this invocation's skip.
pub(crate) fn open<'s>(dir: &Path, skip: &'s Skip) -> anyhow::Result<Repo<'s>> {
    Repo::open(dir, caller(), skip)
}

#[derive(Parser)]
#[command(
    name = "atelier",
    version,
    about = "Tracks work in this repository. Start with `atelier status`."
)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Who this thread is, what it holds, what each thing needs, and the next command.
    Status,
    /// Which components and merge checks a change touches, as `atelier merge` selects them, one fact a line.
    ///
    /// With no revision it forecasts this branch, as `atelier status` does: HEAD merged into the base's tip, read by the base tip's config and components and those the merge adds; where it conflicts, its changes since it forked. HEAD already in the base, or a backlog or mission branch, has nothing to forecast.
    ///
    /// With <BASE> it compares two revisions directly, `git diff --no-renames <BASE> <HEAD>`, read by <BASE>'s config and components and those <HEAD> adds. A revision that names no commit, a diff that fails or descriptors that do not validate refuse with a non-zero exit, never an empty answer.
    ///
    /// Each line is a label and its value: `Changed paths:`, `Components:` (names, comma-separated, or `none touched`, or `not enabled`), one `Runs:` or `Skips:` per merge check by its identity as `merge` prints it, `Not run:` per component the merged tree removes, and `Merge checks:` with the counts.
    Affected {
        /// The revision whose config and components select the checks; with none, this branch's forecast.
        base: Option<String>,
        /// The revision compared with <BASE>; HEAD unless given.
        #[arg(requires = "base")]
        head: Option<String>,
    },
    /// Validate every record in this checkout, and list record changes not committed yet.
    Check {
        /// Run as this Git hook, with the arguments Git gave the hook.
        #[arg(long, value_name = "HOOK")]
        hook: Option<check::Hook>,
        #[arg(
            requires = "hook",
            trailing_var_arg = true,
            allow_hyphen_values = true,
            hide = true
        )]
        args: Vec<String>,
    },
    /// Install Atelier's Git hooks in this clone, keeping any hook it has as <name>.local; or with a harness, its session hooks in this repository.
    Setup { harness: Option<setup::Harness> },
    /// One item in full with its reviews, or one mission on one page with its items, disputed findings and the rules its commits passed, found on the base or on any named branch this clone has, local or fetched, and saying where it was read from. It fetches nothing.
    ///
    /// Where the base's config sets components = true, an item also shows a `Components:` line after its blockers: for a started item, the components its branch's diff since it forked from the base's tip touches, among the base tip's components and its branch tip's; for a merged item, those its merge's diff against its first parent touches, among the base tip's components alone. An item not started, or merged before merges carried the `Atelier-Merge:` trailer, shows no such line.
    Show { id: String },
    /// The history of actions, read from Git, one line each, the 30 newest first, or with --all every one oldest first: of everything, of one item, or of one mission with its plan reviews and its items. With --summary, summarizes merged items in the window and current open, blocked, and deferred counts.
    ///
    /// With no --all it ends by saying how many older actions it left out, and a line over 300 characters is cut to 300 and says to add --all to read it whole. With --all each line is whole, in the order a script can rely on.
    ///
    /// Each line is the commit's time in UTC, the commit, the item or mission, the action, the thread that acted or `-` where no record holds one, then what changed, and last each rule its commit skipped as `skip <rule>: <reason> (by <thread>)`, or `(thread not recorded)` in a commit from before the thread was. Where a commit that passed a rule names the thread that ran the command, its action's line shows that thread. The first five hold no space; what changed and the skips are parts separated by `; `.
    ///
    /// The actions are start, take-over, submit, review, verdict, merge, settle, lead, drop and close, and change: a record in a commit that passed a rule with none of the others on it, which is `merge` when the commit is an Atelier merge. A status move reads `<from> -> <to>`, and `new` is a record the commit added. `log` sees commits, not commands: two actions on one record in one commit show as their net change. History from before items were open also holds `ready`, the go-ahead they then needed.
    Log {
        /// An item or a mission.
        id: Option<String>,
        /// Only actions committed at or after this RFC 3339 time, or this date's start in UTC (YYYY-MM-DD).
        #[arg(long, value_name = "TIME", value_parser = since)]
        since: Option<chrono::DateTime<chrono::Utc>>,
        /// Only actions committed at or before this RFC 3339 time, or this date's start in UTC (YYYY-MM-DD).
        #[arg(long, value_name = "TIME", value_parser = since)]
        until: Option<chrono::DateTime<chrono::Utc>>,
        /// Every action, oldest first, each line whole, for a script; without it, the 30 newest, newest first, each at most 300 characters.
        #[arg(long, conflicts_with = "summary")]
        all: bool,
        /// Summarize lifecycle metrics for items merged in the window and current open, blocked, and deferred counts.
        #[arg(long, conflicts_with = "all")]
        summary: bool,
        /// Only the actions of items whose change touches this component of the base's last commit, where its config sets components = true: a merged item's merge against its first parent, a started item's branch since it forked. History is read against today's components, so a change to a directory before it joined the component counts, and one to a component's old directory before a move does not. An item merged before merges carried the `Atelier-Merge:` trailer has no diff to read and is never listed.
        #[arg(long, value_name = "NAME", conflicts_with = "summary")]
        component: Option<String>,
    },
    /// All open work on the base, grouped by mission and then by label, and then what is proposed on branches not yet merged; each flag given narrows it. It reads the branches this clone has, local and fetched, and fetches nothing.
    List {
        /// Only items a thread could start now: open, their blockers done, their mission agreed.
        #[arg(long)]
        startable: bool,
        /// Only items with a blocker that is not done.
        #[arg(long)]
        blocked: bool,
        /// Only items labelled needs-human.
        #[arg(long)]
        needs_human: bool,
        /// Only this mission's items.
        #[arg(long, value_name = "ID")]
        mission: Option<String>,
        /// Only items, and missions, with this label.
        #[arg(long, value_name = "LABEL")]
        label: Option<String>,
        /// Only what you hold as implementer, reviewer or lead.
        #[arg(long)]
        mine: bool,
        /// Finished missions and items, done or dropped, instead of open ones.
        #[arg(long)]
        done: bool,
        /// Only what is proposed: missions open on branches not yet merged, the items those branches add, and the record changes they hold, each with its branch.
        #[arg(long, conflicts_with = "done")]
        proposed: bool,
        /// Instead, the deferred findings of done items that nobody has taken into an item or dropped.
        #[arg(long, conflicts_with_all = ["startable", "blocked", "needs_human", "mission", "label", "mine", "done", "proposed"])]
        deferred: bool,
        /// Instead, each rebutted finding of an open or done item with what the next round made of it, and each plan-review round whose reviewers' verdicts differ; with --mission, only that mission's.
        #[arg(long, conflicts_with_all = ["startable", "blocked", "needs_human", "label", "mine", "done", "deferred", "proposed"])]
        disputed: bool,
    },
    /// Create an open item in this checkout, on any branch `start` made that will merge (a started item's, whether you implement or review it, a mission's or a backlog branch), and commit nothing; it prints the path and the Git command that commits it. The item reaches the base with that branch's merge. A thread with no branch makes one with `start --backlog`. A mission is made by `start --mission`.
    New {
        #[arg(value_parser = NonEmptyStringValueParser::new())]
        title: String,
        /// Make the item part of this mission.
        #[arg(long = "in", value_name = "MISSION", conflicts_with = "mission")]
        into: Option<String>,
        /// Refused: a mission is made on its own branch by `atelier start --mission "<title>"`.
        #[arg(long)]
        mission: bool,
        /// Make the item from a deferred finding of a done item, named as `atelier list --deferred` prints it, and mark the finding taken, on any branch that will merge: a backlog branch, a started item's branch or a mission's branch.
        #[arg(long, value_name = "FINDING", conflicts_with = "mission")]
        from: Option<String>,
    },
    // No longer a command, and kept hidden so that a thread which still runs
    // it is told why rather than that the word is unknown.
    #[command(hide = true, disable_help_flag = true)]
    Ready {
        #[arg(trailing_var_arg = true, allow_hyphen_values = true, hide = true)]
        args: Vec<String>,
    },
    /// Start an item on its own branch, take one over, or create a mission or backlog branch.
    ///
    /// With a remote, pushing the branch claims it. `start <id>` fetches the base first and
    /// refuses an item already done or dropped there. In the base checkout, `start` leaves
    /// the base checked out and prints the `git worktree add` command to run.
    #[command(group(ArgGroup::new("what").required(true).args(["id", "new", "mission", "backlog"])))]
    Start {
        id: Option<String>,
        /// Create an item already started, for work asked for directly, with this title.
        #[arg(long, value_name = "TITLE", value_parser = NonEmptyStringValueParser::new())]
        new: Option<String>,
        /// Create a proposed mission with this title on a new branch named for it, where its plan is written.
        #[arg(long, value_name = "TITLE", value_parser = NonEmptyStringValueParser::new())]
        mission: Option<String>,
        /// Make the branch backlog/<SLUG> at the base's tip, for record changes tied to no item or mission.
        #[arg(long, value_name = "SLUG")]
        backlog: Option<String>,
    },
    #[command(flatten)]
    Record(RecordCommand),
    /// Publish one record command from any checkout, or land this backlog branch's records.
    #[command(args_conflicts_with_subcommands = true)]
    Publish {
        /// Continue the existing publish operation on this branch.
        #[arg(long, value_name = "BRANCH")]
        resume: Option<String>,
        #[command(subcommand)]
        command: Option<RecordCommand>,
    },
    /// List landed branches and clean worktrees eligible for removal.
    Prune {
        /// Remove eligible branches and worktrees.
        #[arg(long)]
        apply: bool,
    },
    /// Submit an item for review or share a committed backlog or mission branch. Only the first review round is required for a new plan. An amendment to an agreed plan needs one independent verdict.
    ///
    /// For an item, tick its Ready for review lines and write its Report first. If the item is
    /// done or dropped on the fetched base, submission stops. Otherwise `submit` commits
    /// the item's directory. With a forge, it pushes the branch and opens its pull request.
    Submit,
    /// Open this round's review file of an item in review, or of a mission's plan, or take it over, and print the brief. It commits nothing.
    Review { id: String },
    /// Record your verdict in your review file, and the item's new status, and commit nothing; it prints the Git command that commits the two.
    Verdict {
        verdict: VerdictArg,
        /// The model you run on, such as gpt-6.1-sol; written into the review file.
        #[arg(long)]
        model: Option<String>,
    },
    /// Answer one review finding in this checkout, with a line the tool writes and checks, and commit nothing. On an item's branch it answers a finding of that item's reviews under `### Responses` in its Report; on a mission's branch, a finding of that mission's plan reviews under `## Plan responses` in its file, and on a backlog branch one of any mission's. It refuses a finding that is not open, a commit that is not on this branch, and, for a condition of an approval, a commit that is not after the conditional verdict. Answering a finding again replaces its line.
    #[command(group(ArgGroup::new("answer").required(true).args(["fixed", "rebutted", "not_built", "declined"])))]
    Respond {
        /// The finding, as `atelier status` and its review print it, such as 2-m2bn.1.
        finding: Option<String>,
        /// It is fixed in this commit, a hash; with none given, in the last commit.
        #[arg(long, value_name = "COMMIT", num_args = 0..=1, default_missing_value = respond::HEAD)]
        fixed: Option<String>,
        /// An item's finding is wrong, for this fact, on one line in single quotes; the next round's reviewer keeps or withdraws it.
        #[arg(long, value_name = "FACT")]
        rebutted: Option<String>,
        /// An item's finding is real and not worth building, for this reason, on one line in single quotes; the mission's lead rules on it.
        #[arg(long, value_name = "REASON")]
        not_built: Option<String>,
        /// A plan review's finding is not acted on, for this reason, on one line in single quotes.
        #[arg(long, value_name = "REASON")]
        declined: Option<String>,
        /// On a backlog branch, the mission whose plan review holds the finding, where several missions in this checkout have a review of that name. A mission's own branch answers only its own.
        #[arg(long, value_name = "ID")]
        mission: Option<String>,
    },
    /// Merge this branch's approved item into the base once its checks pass: through the forge's merge of its pull request where a forge is configured, else by moving the local base to a merge commit. The item is done once merged. A backlog branch, which changes records alone, merges once its records are valid on the merged tree, with no review. Once merged, it deletes the branch here and on the forge's remote, leaving this checkout on a detached HEAD, and closes the pull request of each item a backlog branch dropped.
    Merge {
        /// Merge an item nobody reviewed, whose correctness is evident from its diff, giving why.
        #[arg(long, value_name = "WHY")]
        trivial: Option<String>,
    },
}

#[derive(Subcommand, serde::Serialize, serde::Deserialize)]
enum RecordCommand {
    /// Change the front-matter fields of an item or an open mission.
    #[command(group(ArgGroup::new("fields").required(true).multiple(true)))]
    Set {
        id: String,
        #[arg(long, group = "fields", value_parser = NonEmptyStringValueParser::new())]
        title: Option<String>,
        /// The item's priority.
        #[arg(long, group = "fields")]
        priority: Option<PriorityArg>,
        /// Comma-separated; replaces the labels, and "" clears them.
        #[arg(long, group = "fields", value_name = "LABELS")]
        labels: Option<String>,
        /// The item's mission; "" takes it out of its mission.
        #[arg(long, group = "fields", value_name = "MISSION")]
        mission: Option<String>,
        /// Comma-separated item IDs; replaces the item's blockers, and "" clears them.
        #[arg(long, group = "fields", value_name = "IDS")]
        blocked_by: Option<String>,
        /// On a bug, the item ID or commit hash that introduced it; "" clears it.
        #[arg(long, group = "fields", value_name = "CAUSE")]
        caused_by: Option<String>,
    },
    /// End an item or mission that will not be done. An item, started or not, is dropped on any branch that will merge (a backlog branch, a started item's branch or a mission's branch), and the drop counts once that merges; a started item may instead be dropped in a checkout of its own branch, and its base copy then on a branch that will merge. An agreed mission is dropped on a backlog branch, and a proposed plan on its own branch. A drop of a started item or a proposed plan names each item its branch adds, changes or settles a finding of, with how to carry that over. An item already merged is refused. Given a deferred finding of a done item, named as `atelier list --deferred` prints it, mark it dropped, on any branch that will merge.
    Drop {
        /// An item, a mission, or a finding.
        id: String,
        /// Why it will not be done, on one line.
        #[arg(long)]
        reason: Option<String>,
    },
    /// End an agreed mission whose items are done or dropped and whose Result is written, on a backlog branch, or an open item that will not be built, with its result, on any branch that will merge.
    Close {
        id: String,
        /// The item's result, written into its Report. A mission's is written in its file.
        result: Option<String>,
    },
    /// Lead an agreed mission and see what each of its items needs.
    Lead { mission: String },
}

impl RecordCommand {
    fn name(&self) -> &'static str {
        match self {
            Self::Set { .. } => "set",
            Self::Drop { .. } => "drop",
            Self::Close { .. } => "close",
            Self::Lead { .. } => "lead",
        }
    }

    fn one_shot(&self) -> bool {
        !matches!(self, Self::Close { result: None, .. })
    }

    /// The item this command changes, where `publish` can make the same
    /// change: not a mission, and not a finding, which `publish` does not
    /// settle.
    fn item(&self, repo: &Repo) -> Option<&str> {
        let id = match self {
            Self::Set { id, .. } | Self::Drop { id, .. } | Self::Close { id, .. } => id,
            Self::Lead { .. } => return None,
        };
        (!id.contains('/') && !atelier_core::plan::is_mission(repo, id)).then_some(id)
    }

    fn apply_cli(self, repo: &mut Repo) -> anyhow::Result<Outcome> {
        let finding = matches!(&self, Self::Drop { id, .. } if id.contains('/'));
        let item = self.item(repo).map(str::to_string);
        // `publish` works in a fresh checkout of the base, which has only
        // what the base has.
        let on_base = match &item {
            Some(id) => {
                atelier_core::records::validate_id(id).is_ok()
                    && repo.item_at(&repo.base_tip.clone(), id)?.is_some()
            }
            None => !finding,
        };
        let publishable = self.one_shot() && on_base;
        let foreign_item = item
            .as_deref()
            .is_some_and(|id| repo.branch.as_deref() != Some(&repo.branch_of(id)));
        let what = match &self {
            Self::Set { .. } => "these fields",
            _ => "this change",
        };
        let publish = || {
            let args: Vec<_> = std::env::args()
                .skip(1)
                .map(|arg| atelier_core::say::quoted(&arg))
                .collect();
            format!("atelier publish {}", args.join(" "))
        };
        let mut outcome = self.apply(repo)?;
        if let Outcome::Rule(ref mut refused) = outcome {
            if publishable
                && refused
                    .rules
                    .contains(&atelier_core::say::rule_on_base(&repo.base))
            {
                refused.next = Some(format!("Publish this change with `{}`.", publish()));
            }
        } else if let Outcome::Written(done) = &mut outcome {
            if foreign_item && publishable {
                let hint = format!("To publish {what} separately, run `{}`.\n", publish());
                done.text.insert_str(done.summary.len(), &hint);
            }
        }
        Ok(outcome)
    }

    fn apply(self, repo: &mut Repo) -> anyhow::Result<Outcome> {
        match self {
            Self::Set {
                id,
                title,
                priority,
                labels,
                mission,
                blocked_by,
                caused_by,
            } => {
                let priority = priority.map(|priority| match priority {
                    PriorityArg::Critical => Priority::Critical,
                    PriorityArg::High => Priority::High,
                    PriorityArg::Medium => Priority::Medium,
                    PriorityArg::Low => Priority::Low,
                });
                let fields = plan::Fields {
                    title,
                    priority,
                    labels,
                    mission,
                    blocked_by,
                    caused_by,
                };
                plan::set(repo, &id, fields)
            }
            Self::Drop { id, reason } => plan::drop(repo, &id, reason.as_deref()),
            Self::Close { id, result } => plan::close(repo, &id, result.as_deref()),
            Self::Lead { mission } => views::lead(repo, &mission),
        }
    }
}

fn since(text: &str) -> Result<chrono::DateTime<chrono::Utc>, String> {
    atelier_core::log::since(text)
}

#[derive(Clone, Copy, ValueEnum, serde::Serialize, serde::Deserialize)]
enum PriorityArg {
    Critical,
    High,
    Medium,
    Low,
}

#[derive(Clone, Copy, ValueEnum)]
enum VerdictArg {
    /// No fix-now finding is open.
    Approve,
    /// An item's approval on condition that its implementer fixes each fix-now finding your file holds open, which `merge` checks with no second round. Never a plan review's.
    Conditional,
    /// Your review file holds an open fix-now finding.
    Changes,
}

fn main() -> ExitCode {
    let cli = match Cli::try_parse() {
        Ok(cli) => cli,
        // A usage error, or the help asked for.
        Err(error) => {
            let _ = error.print();
            let skip = Skip::new(skip_variable().as_deref());
            if error.use_stderr() && skip.reason().is_some() {
                eprint!("{}", output::not_skippable());
            }
            return ExitCode::from(error.exit_code() as u8);
        }
    };
    // A skip needs its reason. A checkout cannot be refused, so the
    // post-checkout hook only says so.
    let variable = skip_variable();
    if variable
        .as_deref()
        .is_some_and(|reason| reason.trim().is_empty())
    {
        let hook = match &cli.command {
            Command::Check { hook, .. } => *hook,
            _ => None,
        };
        if !matches!(hook, Some(check::Hook::PostCheckout)) {
            let _ = std::io::stderr().write_all(output::blank_skip(true).as_bytes());
            return ExitCode::from(1);
        }
        print!("{}", output::blank_skip(false));
    }
    // The thread running this command, which a commit's trailers name
    // beside each rule it passes.
    let skip = Skip::new(variable.as_deref()).by(caller());
    // `check` reads the records itself, and reports a config that does not
    // read rather than stopping at it.
    if let Command::Check { hook, args } = &cli.command {
        let checked = match hook {
            None => check::check(&skip),
            Some(hook) => check::hook(*hook, args, &skip),
        };
        return exit(checked, &skip);
    }
    let here = std::env::current_dir();
    let result = here
        .map_err(anyhow::Error::from)
        .and_then(|here| open(&here, &skip))
        .and_then(|mut repo| match cli.command {
            Command::Status => commands::status(&mut repo).map(Outcome::Done),
            Command::Affected { base, head } => {
                commands::affected(&mut repo, base.as_deref(), head.as_deref())
            }
            Command::Check { .. } => unreachable!("check runs before the repository is opened"),
            Command::Setup { harness: None } => setup::git_hooks(&repo.root),
            Command::Setup {
                harness: Some(harness),
            } => setup::harness(&repo.root, harness),
            Command::Show { id } => views::show(&mut repo, &id),
            Command::Log {
                id,
                since,
                until,
                all,
                summary,
                component,
            } => history::log(
                &mut repo,
                id.as_deref(),
                since,
                until,
                all,
                summary,
                component.as_deref(),
            ),
            Command::List { deferred: true, .. } => views::deferred(&mut repo),
            Command::List {
                disputed: true,
                mission,
                ..
            } => views::disputed(&mut repo, mission.as_deref()),
            Command::List {
                startable,
                blocked,
                needs_human,
                mission,
                label,
                mine,
                done,
                proposed,
                deferred: false,
                disputed: false,
            } => {
                let filter = atelier_core::Filter {
                    startable,
                    blocked,
                    needs_human,
                    mission,
                    label,
                    mine,
                    done,
                    proposed,
                };
                views::list(&mut repo, &filter)
            }
            Command::New {
                title,
                into,
                mission,
                from,
            } => plan::new(&mut repo, &title, into, mission, from.as_deref()),
            Command::Ready { .. } => Ok(Outcome::Refused(output::no_go_ahead())),
            Command::Start { id: Some(id), .. } => commands::start(&mut repo, &id),
            Command::Start {
                new: Some(title), ..
            } => commands::start_new(&mut repo, &title),
            Command::Start {
                mission: Some(title),
                ..
            } => commands::start_mission(&mut repo, &title),
            Command::Start {
                backlog: Some(slug),
                ..
            } => commands::start_backlog(&mut repo, &slug),
            Command::Start { .. } => {
                unreachable!("clap requires an ID, --new, --mission or --backlog")
            }
            Command::Submit => commands::submit(&mut repo),
            Command::Review { id } => review::review(&mut repo, &id),
            Command::Verdict { verdict, model } => {
                let verdict = match verdict {
                    VerdictArg::Approve => Verdict::Approve,
                    VerdictArg::Conditional => Verdict::Conditional,
                    VerdictArg::Changes => Verdict::Changes,
                };
                review::verdict(&mut repo, verdict, model)
            }
            Command::Record(command) => command.apply_cli(&mut repo),
            Command::Publish { command, resume } => {
                publish::run(&mut repo, command, resume.as_deref())
            }
            Command::Prune { apply } => prune::run(&mut repo, apply),
            Command::Respond {
                finding,
                fixed,
                rebutted,
                not_built,
                declined,
                mission,
            } => {
                let given = respond::Given {
                    finding,
                    fixed,
                    rebutted,
                    not_built,
                    declined,
                    mission,
                };
                respond::respond(&mut repo, given)
            }
            Command::Merge { trivial } => {
                merge::merge(&repo.root, repo.caller.clone(), trivial, &skip)
            }
        });
    exit(result, &skip)
}

/// Prints the outcome, after each rule `skip` passed. Every refusal of a
/// rule was passed or offered the skip, so a refusal or an error while a
/// reason is given is of something that cannot be skipped.
fn exit(result: anyhow::Result<Outcome>, skip: &Skip) -> ExitCode {
    let (out, err, code) = match result {
        Ok(Outcome::Written(done)) => (done.text, String::new(), 0),
        Ok(Outcome::Done(text)) => (text, String::new(), 0),
        Ok(Outcome::Rule(refused)) => (String::new(), commands::refusal_text(refused), 1),
        Ok(Outcome::Refused(text)) => (String::new(), text, 1),
        Ok(Outcome::NotYet(text) | Outcome::Behind(text)) => (text, String::new(), 3),
        // It says itself how a reason passes it, so it is no "cannot be
        // skipped" below.
        Ok(Outcome::Unnamed(text)) => {
            let _ = std::io::stdout().write_all(output::skipped(&skip.passed()).as_bytes());
            let _ = std::io::stderr().write_all(text.as_bytes());
            return ExitCode::from(1);
        }
        Err(error) => (String::new(), format!("atelier: {error:#}\n"), 2),
    };
    let mut err = err;
    if code == 1 || code == 2 {
        err += &skip
            .reason()
            .map_or(String::new(), |_| output::not_skippable());
    }
    // A closed stdout, as under `| head`, is no failure of the command.
    let out = output::skipped(&skip.passed()) + &out;
    let _ = std::io::stdout().write_all(out.as_bytes());
    let _ = std::io::stderr().write_all(err.as_bytes());
    ExitCode::from(code)
}
