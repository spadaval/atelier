use crate::model::{is_open, Decision, Finding, FindingName, Response, ReviewName, Verdict};
use crate::records::body::{
    checklist_headings, section, CHECKLIST_HEADING, LEGACY_CHECKLIST_HEADING, PLAN_RESPONSES,
};
use crate::records::{ids, ItemDir, MissionDir, Problem, ReviewFile};
use crate::review::waits_on_lead;
use std::path::Path;

/// What is wrong with `items` and `missions`, which are every item and
/// mission of a checkout, so that a `blocked_by` or a `mission` can be
/// checked against them. Reading already refused what does not parse, such
/// as an unknown status.
pub fn validate(items: &[ItemDir], missions: &[MissionDir]) -> Vec<Problem> {
    let mut problems = Vec::new();
    for dir in missions {
        let mission = &dir.mission;
        id_problem(&dir.path, &mission.id, &mut problems);
        if section(&mission.body, 2, "Outcome").is_none() {
            let message = "the mission has no `## Outcome` section";
            problems.push(Problem::new(&dir.path, "Outcome", message));
        }
        problems.extend(dir.malformed_responses());
        let named = reviews(&dir.reviews, &[], &[], &mut problems);
        for response in dir.responses() {
            let finding = response.finding();
            if !named(finding) {
                let message =
                    format!("`{finding}` names no finding of this mission's plan reviews");
                problems.push(Problem::new(&dir.path, PLAN_RESPONSES, message));
            }
        }
        for review in &dir.reviews {
            if review.review.verdict == Some(Verdict::Conditional) {
                let message = "conditional, which only an item's review gives: a plan review approves or asks for changes";
                problems.push(Problem::new(&review.path, "verdict", message));
            }
        }
    }
    for dir in items {
        validate_item(dir, items, missions, &mut problems);
    }
    problems
}

/// A problem with `id` when it is no ID or not the name of the directory
/// its record `path` is in.
fn id_problem(path: &Path, id: &str, problems: &mut Vec<Problem>) {
    let dir_name = path
        .parent()
        .and_then(|p| p.file_name())
        .unwrap_or_default();
    if let Err(message) = ids::validate_id(id) {
        problems.push(Problem::new(path, "id", message));
    } else if dir_name != id {
        let message = format!("`{id}` is not its directory's name");
        problems.push(Problem::new(path, "id", message));
    }
}

fn validate_item(
    dir: &ItemDir,
    items: &[ItemDir],
    missions: &[MissionDir],
    problems: &mut Vec<Problem>,
) {
    let item = &dir.item;
    id_problem(&dir.path, &item.id, problems);
    let mut problem =
        |field: &str, message: String| problems.push(Problem::new(&dir.path, field, message));
    if let Some(mission) = &item.mission {
        if !missions.iter().any(|m| m.mission.id == *mission) {
            problem("mission", format!("`{mission}` names no mission"));
        }
    }
    for blocker in &item.blocked_by {
        if !items.iter().any(|other| other.item.id == *blocker) {
            problem("blocked_by", format!("`{blocker}` names no item"));
        }
    }
    if let Some(cause) = &item.caused_by {
        if ids::validate_id(cause).is_err() && !is_commit(cause) {
            problem(
                "caused_by",
                format!("`{cause}` is neither an item ID nor a commit hash"),
            );
        }
    }
    if section(&item.body, 2, "Goal").is_none() {
        problem("Goal", "the item has no `## Goal` section".into());
    }
    // One checklist: `## Ready for review`, or a legacy record's
    // `## Done when`, which stays as written.
    let headings: Vec<&str> = checklist_headings(&item.body)
        .into_iter()
        .map(|(heading, _)| heading)
        .collect();
    let both = [CHECKLIST_HEADING, LEGACY_CHECKLIST_HEADING]
        .iter()
        .all(|wanted| headings.contains(wanted));
    match headings.as_slice() {
        [] => problem(
            CHECKLIST_HEADING,
            format!("the item has no `## {CHECKLIST_HEADING}` section"),
        ),
        [_] => {}
        _ if both => problem(
            CHECKLIST_HEADING,
            format!(
                "the item has both `## {CHECKLIST_HEADING}` and `## {LEGACY_CHECKLIST_HEADING}` \
                 sections; keep only `## {CHECKLIST_HEADING}`"
            ),
        ),
        [heading, ..] => problem(
            heading,
            format!("the item has more than one `## {heading}` section"),
        ),
    }

    let decisions = dir.decisions().unwrap_or_else(|p| {
        problems.push(p);
        Vec::new()
    });
    problems.extend(dir.malformed_responses());
    let responses = dir.responses();
    let named = reviews(&dir.reviews, &decisions, &responses, problems);
    let mut problem =
        |field: &str, message: String| problems.push(Problem::new(&dir.path, field, message));
    for decision in &decisions {
        if let Some(name) = decision.finding.as_ref().filter(|name| !named(name)) {
            let field = format!("Decisions: {}", decision.question);
            let message = format!("`Finding: {name}` names no finding of this item's reviews");
            problem(&field, message);
        }
    }
    for response in &responses {
        if !named(response.finding()) {
            let message = format!(
                "`{}` names no finding of this item's reviews",
                response.finding()
            );
            problem("Responses", message);
        }
    }
}

/// What is wrong with the reviews of one item or mission, given its
/// decisions and responses. Returns whether a finding name is one of theirs, counting
/// every name in a review whose findings do not read, which is reported
/// once.
fn reviews<'a>(
    reviews: &'a [ReviewFile],
    decisions: &[Decision],
    responses: &[Response],
    problems: &mut Vec<Problem>,
) -> impl Fn(&FindingName) -> bool + 'a {
    let mut findings: Vec<Finding> = Vec::new();
    let mut unread: Vec<&ReviewName> = Vec::new();
    for review in reviews {
        if review.review.round != review.name.round {
            let message = format!("round {} is not the file name's round", review.review.round);
            problems.push(Problem::new(&review.path, "round", message));
        }
        match review.findings() {
            Ok(found) => findings.extend(found),
            Err(problem) => {
                problems.push(problem);
                unread.push(&review.name);
            }
        }
    }
    let named = |name: &FindingName| {
        findings.iter().any(|f| f.name == *name) || unread.contains(&&name.review)
    };
    for review in reviews {
        for finding in findings.iter().filter(|f| f.name.review == review.name) {
            let field = format!("## Finding {}: {}", finding.name.number, finding.title);
            if let Some(was) = &finding.was {
                if !named(was) || was.review.round >= review.name.round {
                    let message = format!("`Was: {was}` names no finding of an earlier round");
                    problems.push(Problem::new(&review.path, field, message));
                }
            }
            // One answered `not built` waits on the lead, and `merge` holds it.
            if review.review.verdict == Some(Verdict::Approve)
                && is_open(finding, &findings, decisions)
                && waits_on_lead(&finding.name, &findings, responses).is_none()
            {
                let message = format!("approve, while fix-now finding {} is open", finding.name);
                problems.push(Problem::new(&review.path, "verdict", message));
            }
        }
    }
    move |name: &FindingName| {
        findings.iter().any(|f| f.name == *name) || unread.contains(&&name.review)
    }
}

/// An abbreviated or full commit hash, SHA-1 or SHA-256.
fn is_commit(text: &str) -> bool {
    (7..=64).contains(&text.len())
        && text
            .chars()
            .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
}
