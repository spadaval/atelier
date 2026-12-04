//! `respond`: answers one review finding with a line the tool writes, so
//! that none is formatted by hand. An item's finding is answered on the
//! item's branch, under `### Responses` in its Report; a plan review's on
//! the mission's branch or a backlog branch, under `## Plan responses` in
//! `mission.md`. The answer is checked before anything is written, and
//! nothing is committed.

use crate::commands::Outcome;
use anyhow::Result;
use atelier_core::actions::Unfixed;
use atelier_core::model::{Finding, FindingName, Named, PlanResponse, Response, Status};
use atelier_core::plan::{guidance_for, misplaced, Belongs};
use atelier_core::records::{validate_id, Problem};
use atelier_core::repo::{item_path, mission_dir, mission_path};
use atelier_core::say::{self, Guidance};
use atelier_core::{git, Repo};

/// What `respond` was given: the finding, and one answer.
pub struct Given {
    pub finding: Option<String>,
    /// The commit named after `--fixed`, or `HEAD` where none was.
    pub fixed: Option<String>,
    pub rebutted: Option<String>,
    pub not_built: Option<String>,
    pub declined: Option<String>,
    pub mission: Option<String>,
}

/// What `--fixed` names when no commit follows it.
pub const HEAD: &str = "HEAD";

/// An answer, by the flag that gives it.
enum How {
    Fixed(String),
    Rebutted(String),
    NotBuilt(String),
    Declined(String),
}

impl How {
    fn flag(&self) -> &'static str {
        match self {
            How::Fixed(_) => "--fixed",
            How::Rebutted(_) => "--rebutted",
            How::NotBuilt(_) => "--not-built",
            How::Declined(_) => "--declined",
        }
    }
}

pub fn respond(repo: &mut Repo, given: Given) -> Result<Outcome> {
    let Given {
        finding,
        fixed,
        rebutted,
        not_built,
        declined,
        mission,
    } = given;
    // `respond --fixed <finding>` reads the finding as the commit; a
    // finding's name is never a hash, so it is the finding.
    let (finding, fixed) = match (finding, fixed) {
        (None, Some(name)) if name.parse::<FindingName>().is_ok() => {
            (Some(name), Some(HEAD.to_string()))
        }
        given => given,
    };
    let Some(name) = finding else {
        return Ok(Outcome::Refused(no_finding()));
    };
    let Ok(finding) = name.parse::<FindingName>() else {
        return Ok(Outcome::Refused(not_a_finding(&name)));
    };
    let how = (fixed.map(How::Fixed))
        .or(rebutted.map(How::Rebutted))
        .or(not_built.map(How::NotBuilt))
        .or(declined.map(How::Declined))
        .expect("clap requires one answer");
    let refused = match repo.current()? {
        Some(located) => on_item(repo, &located.id, &finding, how, mission.as_deref())?,
        None => on_plan(repo, &finding, how, mission.as_deref())?,
    };
    Ok(match refused {
        Ok(done) => Outcome::Done(done),
        Err(Refusal::Text(text)) => Outcome::Refused(refused_text(&finding, &text)),
        Err(Refusal::Rule(refused)) => refused.into(),
    })
}

/// Why `respond` wrote nothing: for a reason said here, or by a rule of
/// where records are written, which a skip passes.
enum Refusal {
    Text(String),
    Rule(atelier_core::Refused),
}

type Answered = std::result::Result<String, Refusal>;

fn refuse(text: String) -> Result<Answered> {
    Ok(Err(Refusal::Text(text)))
}

/// Answers `finding` of the item `id`, whose branch is checked out, in its
/// record as this checkout holds it.
fn on_item(
    repo: &mut Repo,
    id: &str,
    finding: &FindingName,
    how: How,
    mission: Option<&str>,
) -> Result<Answered> {
    if mission.is_some() {
        return refuse(format!("`--mission` names the mission whose plan review holds the finding, and this checkout is on the branch of item {id}, where its own findings are answered: an item's branch changes no mission.\n"));
    }
    if let How::Declined(_) = how {
        return refuse(format!("`--declined` answers a finding of a plan review, and this checkout is on the branch of item {id}. An item's finding is answered `--fixed`, `--rebutted '<fact>'` where it is wrong, or `--not-built '<reason>'` where it is real and not worth building, which takes it to your mission's lead.\n"));
    }
    let mut dir = repo.store().item(id)?;
    if dir.item.id != id {
        return refuse(other_id(&item_path(id), id, &dir.item.id));
    }
    let open = dir.open_findings()?;
    let Some(found) = open.iter().find(|f| f.name == *finding) else {
        let reviews = format!("{id}'s reviews");
        return refuse(not_open(finding, &reviews, &dir.findings()?, &open));
    };
    let finding = finding.clone();
    let mut took_head = false;
    let response = match how {
        How::Fixed(named) => {
            took_head = named == HEAD;
            let head = git::head(&repo.root)?;
            let named = if took_head { head.clone() } else { named };
            let commit = match repo.fix_of(&dir, &finding, &named, &head)? {
                Ok(commit) => commit,
                Err(why) => return refuse(not_a_fix(&finding, &why, took_head)),
            };
            let responses = dir.responses();
            let own = responses.iter().filter(|r| *r.finding() == finding);
            let own: Vec<Option<&str>> = own
                .map(|r| match r {
                    Response::Fixed { commit, .. } => Some(commit.as_str()),
                    _ => None,
                })
                .collect();
            let commit = as_answered(repo, &own, commit)?;
            Response::Fixed { finding, commit }
        }
        How::Rebutted(fact) => match one_line("--rebutted", "fact", &fact) {
            Ok(fact) => Response::Rebutted { finding, fact },
            Err(text) => return refuse(text),
        },
        How::NotBuilt(reason) => match one_line("--not-built", "reason", &reason) {
            Ok(reason) => Response::NotBuilt { finding, reason },
            Err(text) => return refuse(text),
        },
        How::Declined(_) => unreachable!("refused above"),
    };
    let path = item_path(id);
    let before = dir.item.body.clone();
    if !dir.respond(&response) {
        return refuse(unreadable(&path, "### Responses"));
    }
    let said = said(&found.name, &found.title, &response.reply());
    if dir.item.body == before {
        return Ok(Ok(unchanged(&said, &path)));
    }
    repo.store().write_item(&dir.item)?;
    let (findings, responses) = (dir.findings()?, dir.responses());
    let unanswered: Vec<&Finding> = open
        .iter()
        .filter(|f| atelier_core::answer(&f.name, &findings, &responses).is_none())
        .collect();
    let mut said = said + &left(&dir.malformed_responses(), "### Responses");
    if took_head {
        said += &uncommitted_code(repo)?;
    }
    // `submit` commits the item's directory when it sends the item to
    // review, and that is the next step only for an item on its way there.
    if !matches!(dir.item.status, Status::Building | Status::ChangesRequested) {
        if dir.item.status == Status::Approved {
            // `merge` judges the branch's last commit, not the checkout.
            said += "It counts for `atelier merge` once it is committed; `atelier status` then says what the approval still waits for.\n";
        }
        let message = format!("Answer {} of {id}", found.name);
        let (at, trailers) = (repo.git_at(), repo.skip.trailers());
        let text = say::planned(&said, &Guidance::Own, at, &[path], &message, &trailers);
        return Ok(Ok(text));
    }
    let mut text = format!("{said}Wrote, and did not commit:\n  {path}\n`atelier submit` commits it with the rest of the item's directory.\n");
    text += &match unanswered.as_slice() {
        [] => "Then: atelier submit\n".to_string(),
        unanswered => still_open(unanswered),
    };
    Ok(Ok(text))
}

/// Answers `finding` of a plan review, on a mission's branch or a backlog
/// branch, in the `mission.md` of the mission whose review holds it.
fn on_plan(
    repo: &mut Repo,
    finding: &FindingName,
    how: How,
    mission: Option<&str>,
) -> Result<Answered> {
    if let Some(refused) = misplaced(repo, "respond", Belongs::Backlog)? {
        return Ok(Err(Refusal::Rule(refused)));
    }
    let id = match mission_of(repo, finding, mission)? {
        Ok(id) => id,
        Err(text) => return refuse(text),
    };
    if let How::Rebutted(_) | How::NotBuilt(_) = how {
        return refuse(format!("`{}` answers a finding of an item's review, on the item's branch, and {finding} is a finding of mission {id}'s plan review. A planner answers one `--fixed`, once the plan is changed and committed, or `--declined '<reason>'`.\n", how.flag()));
    }
    let mut dir = repo.store().mission(&id)?;
    if dir.mission.id != id {
        return refuse(other_id(&mission_path(&id), &id, &dir.mission.id));
    }
    let answerable = dir.answerable()?;
    let Some(found) = answerable.iter().find(|f| f.name == *finding) else {
        let reviews = format!("mission {id}'s plan reviews");
        return refuse(not_open(finding, &reviews, &dir.findings()?, &answerable));
    };
    let finding = finding.clone();
    let response = match how {
        How::Fixed(named) => {
            let took_head = named == HEAD;
            let head = git::head(&repo.root)?;
            let named = if took_head { head.clone() } else { named };
            let commit = match repo.fix_commit(&named, &head)? {
                Ok(commit) => commit,
                Err(why) => return refuse(not_a_fix(&finding, &why, took_head)),
            };
            let responses = dir.responses();
            let own = responses.iter().filter(|r| *r.finding() == finding);
            let own: Vec<Option<&str>> = own
                .map(|r| match r {
                    PlanResponse::Fixed { commit, .. } => Some(commit.as_str()),
                    PlanResponse::Declined { .. } => None,
                })
                .collect();
            let commit = as_answered(repo, &own, commit)?;
            PlanResponse::Fixed { finding, commit }
        }
        How::Declined(reason) => match one_line("--declined", "reason", &reason) {
            Ok(reason) => PlanResponse::Declined { finding, reason },
            Err(text) => return refuse(text),
        },
        How::Rebutted(_) | How::NotBuilt(_) => unreachable!("refused above"),
    };
    let path = mission_path(&id);
    let before = dir.mission.body.clone();
    if !dir.respond(&response) {
        return refuse(unreadable(&path, "## Plan responses"));
    }
    let said = said(&found.name, &found.title, &response.reply());
    if dir.mission.body == before {
        return Ok(Ok(unchanged(&said, &path)));
    }
    repo.store().write_mission(&dir.mission)?;
    let said = said + &left(&dir.malformed_responses(), "## Plan responses");
    let message = format!("Answer {} of {id}", found.name);
    let (at, trailers) = (repo.git_at(), repo.skip.trailers());
    let paths = [path];
    Ok(Ok(say::planned(
        &said,
        &guidance_for(repo, &paths),
        at,
        &paths,
        &message,
        &trailers,
    )))
}

/// The mission whose plan review `finding` is answered in, or why none
/// is. On a mission's own branch it is that mission and no other, so that
/// a finding pasted in the wrong checkout changes no other plan. On any
/// other branch, as a backlog branch, it is the one `--mission` names,
/// else the one mission in this checkout with a review of the finding's
/// name.
fn mission_of(
    repo: &Repo,
    finding: &FindingName,
    mission: Option<&str>,
) -> Result<std::result::Result<String, String>> {
    let here = |id: &str| validate_id(id).is_ok() && repo.root.join(mission_path(id)).exists();
    if let Some(Named::Record(own)) = repo.named() {
        return Ok(match mission {
            Some(id) if id != own => Err(format!("This checkout is on the branch of mission {own}, where only its own plan's findings are answered. A finding of mission {id}'s plan review is answered on that mission's branch, or on a backlog branch.\n")),
            _ if !here(&own) => Err(format!("No mission {own} is in this checkout.\n")),
            _ => Ok(own),
        });
    }
    if let Some(id) = mission {
        return Ok(match here(id) {
            true => Ok(id.to_string()),
            false => Err(format!("No mission {id} is in this checkout.\n")),
        });
    }
    let holds = |id: &String| {
        let review = format!("{}/reviews/{}.md", mission_dir(id), finding.review);
        repo.root.join(review).exists()
    };
    let mut owners: Vec<String> = repo.store().ids("missions")?;
    owners.retain(holds);
    Ok(match owners.as_slice() {
        [id] => Ok(id.clone()),
        [] => Err(format!("No mission in this checkout has a plan review {}, which {finding} names. A plan review's finding is answered where its review file is, on the mission's branch or a backlog branch; an item's finding on the item's own branch.\n", finding.review)),
        several => Err(format!("{} missions here have a plan review {}: {}. Name the one you answer with `--mission <id>`.\n", several.len(), finding.review, several.join(", "))),
    })
}

/// The name to write for the fix `commit`, a full hash: the one the
/// record's only answer to the finding already gives that commit, as an
/// abbreviation written by hand, so that the same answer again changes
/// nothing; else the full hash. `own` is each answer the record holds to
/// the finding, with the commit it names when it is `fixed in`.
fn as_answered(repo: &Repo, own: &[Option<&str>], commit: String) -> Result<String> {
    if let [Some(named)] = own {
        if git::resolve_commit(&repo.root, named)?.as_deref() == Some(commit.as_str()) {
            return Ok(named.to_string());
        }
    }
    Ok(commit)
}

/// The record at `path`, read as `id`'s, says it is `found`: a write
/// would go by what it says, to another record.
fn other_id(path: &str, id: &str, found: &str) -> String {
    format!("{path} says its `id` is {found}, and it is {id}'s file, so an answer written from it would replace {found}'s record. Set its `id` to {id} first.\n")
}

/// `text`, the `what` given to `flag`, without the spaces around it, when
/// it is one line that is not empty; else why it is no answer. A line
/// break anywhere in what was given refuses it, a first or last one too:
/// trimming one away would write text that was not given.
fn one_line(flag: &str, what: &str, text: &str) -> std::result::Result<String, String> {
    if text.contains(['\n', '\r']) {
        return Err(format!("The {what} given to `{flag}` holds a line break, and an answer is one line of the record: give it on one line, in single quotes.\n"));
    }
    let text = text.trim();
    if text.is_empty() {
        return Err(format!("`{flag}` needs its {what}, and was given none: `{flag} '<{what}>'`, in single quotes.\n"));
    }
    Ok(text.to_string())
}

fn refused_text(finding: &FindingName, text: &str) -> String {
    format!("`atelier respond {finding}` refused; nothing changed.\n{text}")
}

fn no_finding() -> String {
    "`atelier respond` refused; nothing changed.\nName the finding to answer, as `atelier status` and its review print it: `atelier respond <finding> --fixed`.\n".into()
}

fn not_a_finding(name: &str) -> String {
    format!("`atelier respond {name}` refused; nothing changed.\n`{name}` is not a finding's name, <review>.<number> as in 2-m2bn.1, as `atelier status` and its review print it.\n")
}

/// `finding` is not one to answer among `all`, the findings of `reviews`,
/// where `open` are.
fn not_open(finding: &FindingName, reviews: &str, all: &[Finding], open: &[Finding]) -> String {
    let mut text = match all.iter().any(|f| f.name == *finding) {
        true => format!("{finding} is not an open fix-now finding of {reviews}, so nothing waits on an answer to it.\n"),
        false => format!("{reviews} hold no finding {finding}.\n"),
    };
    match open {
        [] => text += "None of their findings is open.\n",
        open => {
            text += "Those open:\n";
            for finding in open {
                text += &format!("  {}: {}\n", finding.name, finding.title);
            }
        }
    }
    text
}

/// Why the commit `--fixed` names is not written as the fix of `finding`;
/// `took_head` when it named none, and so the last commit.
fn not_a_fix(finding: &FindingName, why: &Unfixed, took_head: bool) -> String {
    let named = match took_head {
        true => "`--fixed` with no commit names the last one, and that ",
        false => "The commit given to `--fixed` ",
    };
    let why = match why {
        Unfixed::NoCommit(commit) => {
            format!("is no single commit of this clone: `{commit}` is not a hash, whole or abbreviated, that names one")
        }
        Unfixed::NotOnBranch { commit } => format!(
            "is not in this branch's history: {} is a commit of another",
            say::short(commit)
        ),
        Unfixed::NotAfterVerdict { commit, verdict } => format!(
            "is not after the verdict: {finding} is a condition of the approval, so its fix is a commit after {}, the one that recorded the conditional verdict, and {} is not. Commit the fix first",
            say::short(verdict),
            say::short(commit)
        ),
        Unfixed::NoVerdictCommit => format!(
            "cannot be shown to follow the verdict: {finding} is a condition of the approval, and no commit on this branch records the conditional verdict. Commit the review file first"
        ),
        Unfixed::NoResponse | Unfixed::Conflicting => {
            unreachable!("a commit is refused for the commit")
        }
    };
    format!("{named}{why}.\n")
}

fn unreadable(path: &str, heading: &str) -> String {
    format!("Written under `{heading}` in {path}, the answer would not read back as given. Look above that heading for a code fence that is not closed.\n")
}

/// What `respond` says first: the finding, and its answer as the record
/// holds it.
fn said(finding: &FindingName, title: &str, reply: &str) -> String {
    format!("Answered {finding} ({title}): {reply}\n")
}

fn unchanged(said: &str, path: &str) -> String {
    format!("{said}{path} holds that answer already; nothing changed.\n")
}

/// The lines under `heading` that still do not read, which `respond`
/// leaves as they are.
fn left(malformed: &[Problem], heading: &str) -> String {
    if malformed.is_empty() {
        return String::new();
    }
    let mut text = format!("Left as they are, since they do not read; delete each under `{heading}` and answer its finding with `atelier respond`:\n");
    for problem in malformed {
        text += &format!("  {}\n", problem.message);
    }
    text
}

/// A note where `--fixed` took the last commit while the checkout holds
/// changes to code that no commit has: the fix may be among them.
fn uncommitted_code(repo: &Repo) -> Result<String> {
    let mut code = git::uncommitted(&repo.root)?;
    code.retain(|path| !path.starts_with(".atelier/"));
    Ok(match code.is_empty() {
        true => String::new(),
        false => format!("It names the last commit, and these changes are in none: {}. If the fix is among them, commit it and run this again.\n", say::some(&code)),
    })
}

fn still_open(unanswered: &[&Finding]) -> String {
    let mut text = "Still to answer, the same way:\n".to_string();
    for finding in unanswered {
        text += &format!("  {}: {}\n", finding.name, finding.title);
    }
    text
}
