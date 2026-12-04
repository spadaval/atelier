//! Conditional approval of an item: the fix-now findings a `conditional`
//! verdict leaves open are its conditions, which the implementer fixes and
//! answers `fixed in <commit>`, and `merge` checks, with no second round of
//! review.

use crate::actions::{approval, Condition, Unfixed};
use crate::model::{is_open, Finding, FindingName, Response, Status, Verdict};
use crate::records::{ItemDir, Problem, ReviewFile};
use crate::review::waits_on_lead;

/// How the item's Responses answer one condition.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    /// No line answers it.
    None,
    /// `fixed in <commit>`.
    Fixed(String),
    /// `rebutted: <fact>`: the implementer disputes it, so a reviewer
    /// judges it in another round.
    Rebutted,
    /// `not built`, on it or a finding it carries, for this reason: it
    /// waits on the lead.
    NotBuilt(String),
    /// Two lines that say different things.
    Conflicting,
}

/// A condition of a conditional approval and its answer.
#[derive(Debug, Clone)]
pub struct Term {
    pub finding: Finding,
    pub answer: Answer,
}

/// The conditional approval of `item`, if its approving review is one.
pub fn conditional(item: &ItemDir) -> Option<&ReviewFile> {
    approval(item).filter(|file| file.review.verdict == Some(Verdict::Conditional))
}

/// The conditions `file`, a conditional verdict of `item`, sets: the
/// fix-now findings of its own still open in `item`'s reviews.
pub fn conditions(item: &ItemDir, file: &ReviewFile) -> Result<Vec<Finding>, Problem> {
    let (findings, decisions) = (item.findings()?, item.decisions()?);
    Ok(findings
        .iter()
        .filter(|f| f.name.review == file.name && is_open(f, &findings, &decisions))
        .cloned()
        .collect())
}

/// How `responses` answer condition `name`, given every finding of the
/// item: its own lines, one unless each says the same, or a `not built`
/// on a finding it carries.
pub fn answer(name: &FindingName, findings: &[Finding], responses: &[Response]) -> Answer {
    let mut own: Vec<&Response> = responses.iter().filter(|r| r.finding() == name).collect();
    own.sort_by_key(|r| format!("{r:?}"));
    own.dedup();
    match own.as_slice() {
        [] => match waits_on_lead(name, findings, responses) {
            Some(reason) => Answer::NotBuilt(reason.to_string()),
            None => Answer::None,
        },
        [Response::Fixed { commit, .. }] => Answer::Fixed(commit.clone()),
        [Response::Rebutted { .. }] => Answer::Rebutted,
        [Response::NotBuilt { reason, .. }] => Answer::NotBuilt(reason.clone()),
        _ => Answer::Conflicting,
    }
}

/// The conditions of `item`'s conditional approval, if it has one, each
/// with its answer in `item`'s Responses.
pub fn terms(item: &ItemDir) -> Result<Vec<Term>, Problem> {
    let Some(file) = conditional(item) else {
        return Ok(Vec::new());
    };
    let (findings, responses) = (item.findings()?, item.responses());
    Ok(conditions(item, file)?
        .into_iter()
        .map(|finding| Term {
            answer: answer(&finding.name, &findings, &responses),
            finding,
        })
        .collect())
}

/// What a term holds `merge` for, read from the record alone, trusting a
/// `fixed in` line: `Repo::approved_requirements` checks its commit. A
/// condition answered `not built` waits on the lead, whatever the review
/// file says of it since the verdict.
pub fn unmet(term: &Term) -> Option<Condition> {
    let (finding, title) = (term.finding.name.clone(), term.finding.title.clone());
    match &term.answer {
        Answer::Fixed(_) => None,
        Answer::NotBuilt(reason) => Some(Condition::WaitsOnLead {
            finding,
            title,
            reason: reason.clone(),
        }),
        Answer::None => Some(Condition::Unfixed {
            finding,
            title,
            why: Unfixed::NoResponse,
        }),
        Answer::Conflicting => Some(Condition::Unfixed {
            finding,
            title,
            why: Unfixed::Conflicting,
        }),
        Answer::Rebutted => Some(Condition::ConditionRebutted { finding, title }),
    }
}

/// The conditions of `item`'s approval it has not met, as its record
/// alone shows them.
pub fn record_unmet(item: &ItemDir) -> Result<Vec<Condition>, Problem> {
    Ok(terms(item)?.iter().filter_map(unmet).collect())
}

/// The findings of done `item` that its conditional approval made
/// conditions and that it merged answered `fixed in <commit>`, with the
/// commit: closed, though no reviewer looked at the fix. `merge` checked
/// each commit.
pub fn discharged(item: &ItemDir) -> Result<Vec<(FindingName, String)>, Problem> {
    if item.item.status != Status::Done {
        return Ok(Vec::new());
    }
    Ok(terms(item)?
        .into_iter()
        .filter_map(|term| match term.answer {
            Answer::Fixed(commit) => Some((term.finding.name, commit)),
            _ => None,
        })
        .collect())
}

/// The round that confirmed `finding` fixed, when a later round carried it
/// as fixed.
pub fn confirmed_in(finding: &FindingName, findings: &[Finding]) -> Option<u32> {
    findings
        .iter()
        .find(|later| {
            later.was.as_ref() == Some(finding)
                && later.name.review.round > finding.review.round
                && later.now == Some(crate::model::Now::Fixed)
        })
        .map(|later| later.name.review.round)
}
