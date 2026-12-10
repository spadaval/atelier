//! What the tool reads from a record's Markdown body: an item's sections,
//! its Responses lines, a mission's Plan responses, a review's findings,
//! and the Decisions entries an item written before `escalate` was removed
//! may hold; and the one line `respond` writes there.

use crate::model::{
    Answer, Decision, Finding, FindingName, Now, Outcome, PlanResponse, Recommendation, Response,
    ReviewName, Settlement, Thread,
};
use crate::records::document::{sections, unfenced_lines};
use crate::records::{ids, Problem};
use std::path::Path;

/// The content under the first heading `heading` of `level` in `text`.
pub(crate) fn section<'a>(text: &'a str, level: usize, heading: &str) -> Option<&'a str> {
    sections(text, level)
        .into_iter()
        .find(|(found, _)| *found == heading)
        .map(|(_, content)| content)
}

/// A review's `## Finding <k>: <title>` sections.
pub(crate) fn findings(
    file: &Path,
    review: &ReviewName,
    body: &str,
) -> Result<Vec<Finding>, Problem> {
    let mut findings: Vec<Finding> = Vec::new();
    for (heading, content) in sections(body, 2) {
        let Some(rest) = heading.strip_prefix("Finding ") else {
            continue;
        };
        let problem = |message: String| Problem::new(file, format!("## {heading}"), message);
        let (number, title) = rest
            .split_once(": ")
            .and_then(|(number, title)| {
                // One spelling per number, as a finding's name has, so the
                // name read is the one the heading is found by.
                let n = number.parse::<u32>().ok();
                Some((n.filter(|n| *n > 0 && n.to_string() == number)?, title))
            })
            .ok_or_else(|| problem("a finding heading is `## Finding <k>: <title>`".into()))?;
        let name = FindingName {
            review: review.clone(),
            number,
        };
        if findings.iter().any(|f| f.name == name) {
            return Err(problem(format!("finding {number} appears twice")));
        }
        findings.push(finding(name, title, content).map_err(problem)?);
    }
    Ok(findings)
}

fn finding(name: FindingName, title: &str, content: &str) -> Result<Finding, String> {
    let mut lines = fields(content).into_iter();
    let recommendation = lines
        .next()
        .and_then(|line| line.strip_prefix("Recommendation: "))
        .ok_or("its first line is not `Recommendation: fix now | defer | no action`")?;
    let recommendation = match recommendation {
        "fix now" => Recommendation::FixNow,
        "defer" => Recommendation::Defer,
        "no action" => Recommendation::NoAction,
        other => {
            return Err(format!(
                "`Recommendation: {other}` is not fix now, defer or no action"
            ))
        }
    };
    let (mut was, mut now, mut decided, mut settlement) = (None, None, None, None);
    for line in lines {
        if let Some(value) = line.strip_prefix("Was: ") {
            set(&mut was, "Was", value.parse()?)?;
        } else if let Some(value) = line.strip_prefix("Now: ") {
            let value = match value {
                "fixed" => Now::Fixed,
                "withdrawn" => Now::Withdrawn,
                "kept" => Now::Kept,
                other => return Err(format!("`Now: {other}` is not fixed, withdrawn or kept")),
            };
            set(&mut now, "Now", value)?;
        } else if let Some(value) = line.strip_prefix("Decided: ") {
            set(&mut decided, "Decided", outcome("Decided", value)?)?;
        } else if let Some(value) = line.strip_prefix("Taken: ") {
            let (item, by) = value
                .split_once(" by ")
                .ok_or_else(|| format!("`{line}` is not `Taken: <item> by <thread>`"))?;
            ids::validate_id(item)?;
            let taken = Settlement::Taken {
                item: item.to_string(),
                by: Thread(by.to_string()),
            };
            set(&mut settlement, "Taken or Dropped", taken)?;
        } else if let Some(value) = line.strip_prefix("Dropped by ") {
            let (by, reason) = value
                .split_once(": ")
                .ok_or_else(|| format!("`{line}` is not `Dropped by <thread>: <reason>`"))?;
            let dropped = Settlement::Dropped {
                by: Thread(by.to_string()),
                reason: reason.to_string(),
            };
            set(&mut settlement, "Taken or Dropped", dropped)?;
        } else if line.starts_with("Recommendation: ") {
            return Err("it has two Recommendation lines".into());
        }
    }
    if was.is_some() != (now.is_some() || decided.is_some()) || (now.is_some() && decided.is_some())
    {
        return Err("a carried finding has a `Was:` line and one `Now:` or `Decided:` line".into());
    }
    // Keeping a finding at a lower recommendation settles it without a fix,
    // so the reviewer who lowers it says why.
    let lowered = now == Some(Now::Kept) && recommendation != Recommendation::FixNow;
    if lowered && !reasoned(content) {
        return Err(
            "a finding carried as `Now: kept` at defer or no action says why, in a line of its own"
                .into(),
        );
    }
    Ok(Finding {
        name,
        title: title.to_string(),
        recommendation,
        was,
        now,
        decided,
        settlement,
    })
}

/// Whether a finding's `content` holds a line of the reviewer's own: one
/// that is no field the tool reads or writes, outside any HTML comment,
/// such as the template's, whether the comment takes one line or several.
fn reasoned(content: &str) -> bool {
    const FIELDS: [&str; 7] = [
        "Recommendation: ",
        "Was: ",
        "Now: ",
        "Decided: ",
        "Response: ",
        "Taken: ",
        "Dropped by ",
    ];
    let mut prose = String::new();
    let mut rest = content;
    while let Some(start) = rest.find("<!--") {
        prose.push_str(&rest[..start]);
        // A comment that is never closed runs to the end.
        rest = rest[start..]
            .find("-->")
            .map_or("", |end| &rest[start + end + 3..]);
    }
    prose.push_str(rest);
    fields(&prose).into_iter().any(|line| {
        let line = line.trim();
        !line.is_empty() && !FIELDS.iter().any(|field| line.starts_with(field))
    })
}

/// `body`, a review's, with the line that records `settlement` added to
/// finding `number`, right after its Recommendation line: that line is
/// outside any fence, so the new one is read whatever else the finding
/// holds. `None` when the review has no such finding.
pub(crate) fn settle(body: &str, number: u32, settlement: &Settlement) -> Option<String> {
    let prefix = format!("Finding {number}: ");
    let (_, content) = sections(body, 2)
        .into_iter()
        .find(|(heading, _)| heading.starts_with(&prefix))?;
    let (begins, first) = unfenced_lines(content)
        .into_iter()
        .find(|(_, line)| !line.trim().is_empty())?;
    // The content is a slice of the body.
    let at = offset(body, content) + begins + first.len();
    let line = match settlement {
        Settlement::Taken { item, by } => format!("Taken: {item} by {by}"),
        Settlement::Dropped { by, reason } => format!("Dropped by {by}: {reason}"),
    };
    let (head, rest) = body.split_at(at);
    Some(format!("{head}\n{line}{rest}"))
}

/// The `### <date>: <question>` entries of an item's `## Decisions`, which
/// `escalate` wrote until it was removed; the Desk's `decide` still answers
/// one until atelier-v958 removes it.
pub(crate) fn decisions(file: &Path, body: &str) -> Result<Vec<Decision>, Problem> {
    let Some(entries) = section(body, 2, "Decisions") else {
        return Ok(Vec::new());
    };
    sections(entries, 3)
        .into_iter()
        .map(|(question, content)| {
            decision(question, content)
                .map_err(|message| Problem::new(file, format!("Decisions: {question}"), message))
        })
        .collect()
}

fn decision(question: &str, content: &str) -> Result<Decision, String> {
    let (mut finding, mut answer, mut outcome_line) = (None, None, None);
    for line in fields(content) {
        if let Some(value) = line.strip_prefix("Finding: ") {
            set(&mut finding, "Finding", value.parse::<FindingName>()?)?;
        } else if let Some(value) = line.strip_prefix("Answer by ") {
            let (by, text) = value
                .split_once(": ")
                .ok_or_else(|| format!("`{line}` is not `Answer by <thread>: <answer>`"))?;
            let text = text.to_string();
            set(
                &mut answer,
                "Answer",
                Answer {
                    by: Thread(by.to_string()),
                    text,
                },
            )?;
        } else if let Some(value) = line.strip_prefix("Outcome: ") {
            set(&mut outcome_line, "Outcome", outcome("Outcome", value)?)?;
        }
    }
    if outcome_line.is_some() && (finding.is_none() || answer.is_none()) {
        return Err("an `Outcome:` needs a `Finding:` and an `Answer by`".into());
    }
    Ok(Decision {
        question: question.to_string(),
        finding,
        answer,
        outcome: outcome_line,
    })
}

/// `body` with `Answer by <by>: <text>`, and `Outcome: <outcome>` when one
/// is given, under the entry of `## Decisions` at `index`, which
/// [`decisions`] reads in the same order. `None` when there is no such
/// entry.
pub fn answer(
    body: &str,
    index: usize,
    by: &Thread,
    text: &str,
    outcome: Option<Outcome>,
) -> Option<String> {
    let entries = section(body, 2, "Decisions")?;
    let (_, content) = *sections(entries, 3).get(index)?;
    let mut lines = format!("Answer by {by}: {text}");
    if let Some(outcome) = outcome {
        lines += &format!("\nOutcome: {outcome}");
    }
    Some(add_after(body, content, &lines))
}

/// `body` with `lines` on the line after the last line of `content`, a
/// section of `body`, that is not blank.
fn add_after(body: &str, content: &str, lines: &str) -> String {
    let (head, tail) = body.split_at(offset(body, content) + content.trim_end().len());
    let end = if tail.starts_with('\n') { "" } else { "\n" };
    format!("{head}\n{lines}{end}{tail}")
}

/// The lines of an item's `### Responses`, under `## Report`, each as the
/// response it is or why it is none, so one bad line hides no other.
pub(crate) fn responses(body: &str) -> Vec<Result<Response, String>> {
    let lines = section(body, 2, "Report").and_then(|report| section(report, 3, "Responses"));
    fields(lines.unwrap_or_default())
        .into_iter()
        .map(response)
        .collect()
}

/// The heading of the section of `mission.md` that holds a planner's
/// answers to plan-review findings. It is a section of its own, never part
/// of `## Result`: a binary from before it existed reads no section it
/// does not know, so to it a proposed mission's Result stays unwritten.
pub(crate) const PLAN_RESPONSES: &str = "Plan responses";

/// The lines of a mission's `## Plan responses`, each as the response it
/// is or why it is none, as [`responses`] reads an item's.
pub(crate) fn plan_responses(body: &str) -> Vec<Result<PlanResponse, String>> {
    fields(section(body, 2, PLAN_RESPONSES).unwrap_or_default())
        .into_iter()
        .map(plan_response)
        .collect()
}

/// The forms of a line of an item's Responses, and of a mission's Plan
/// responses.
const ITEM_FORMS: &str = "`<finding>: fixed in <commit>`, `<finding>: rebutted: <fact>` or `<finding>: not built: <reason>`";
const PLAN_FORMS: &str = "`<finding>: fixed in <commit>` or `<finding>: declined: <reason>`";

/// The finding a response `line` names, and what the line says of it; the
/// line is one of `forms`.
fn named<'a>(line: &'a str, forms: &str) -> Result<(FindingName, &'a str), String> {
    let form = || format!("`{line}` is not {forms}");
    let (finding, reply) = line
        .strip_prefix("- ")
        .unwrap_or(line)
        .split_once(": ")
        .ok_or_else(form)?;
    let finding = finding
        .parse()
        .map_err(|why| format!("{}: {why}", form()))?;
    Ok((finding, reply))
}

fn response(line: &str) -> Result<Response, String> {
    let (finding, reply) = named(line, ITEM_FORMS)?;
    if let Some(commit) = reply.strip_prefix("fixed in ") {
        Ok(Response::Fixed {
            finding,
            commit: commit.to_string(),
        })
    } else if let Some(fact) = reply.strip_prefix("rebutted: ") {
        Ok(Response::Rebutted {
            finding,
            fact: fact.to_string(),
        })
    } else if let Some(reason) = reply.strip_prefix("not built: ") {
        Ok(Response::NotBuilt {
            finding,
            reason: reason.to_string(),
        })
    } else {
        Err(format!("`{line}` is not {ITEM_FORMS}"))
    }
}

fn plan_response(line: &str) -> Result<PlanResponse, String> {
    let (finding, reply) = named(line, PLAN_FORMS)?;
    if let Some(commit) = reply.strip_prefix("fixed in ") {
        Ok(PlanResponse::Fixed {
            finding,
            commit: commit.to_string(),
        })
    } else if let Some(reason) = reply.strip_prefix("declined: ") {
        Ok(PlanResponse::Declined {
            finding,
            reason: reason.to_string(),
        })
    } else {
        Err(format!("`{line}` is not {PLAN_FORMS}"))
    }
}

/// `body`, an item's, with `response` as the one answer to its finding
/// under `### Responses` in the Report, which is added where the body has
/// none: in place of the finding's line that reads, with any other of its
/// lines that read removed, else after the section's last line. Every other
/// line stays as it is, one that does not read among them; and where its
/// one line that reads already says `response`, so does that line, with or
/// without the bullet the tool writes, and the body is unchanged. `None` when the
/// line would not read back as `response`, as under a code fence that is
/// never closed, or a response of more than one line.
pub(crate) fn respond(body: &str, response: &Response) -> Option<String> {
    let finding = response.finding();
    let line = format!("- {finding}: {}", response.reply());
    let own = |text: &str| self::response(text).is_ok_and(|read| read.finding() == finding);
    let read = |body: &str| answers(responses(body), |read| read.finding() == finding);
    // The one answer that already says so stays as its author wrote it.
    if read(body) == std::slice::from_ref(response) {
        return Some(body.to_string());
    }
    let written = match section(body, 2, "Report") {
        None => at_end(body, &format!("## Report\n\n### Responses\n\n{line}")),
        Some(report) => match section(report, 3, "Responses") {
            Some(lines) => put_line(body, lines, &line, own),
            None => add_block(body, report, &format!("### Responses\n\n{line}"), true),
        },
    };
    (read(&written) == std::slice::from_ref(response)).then_some(written)
}

/// `body`, a mission's, with `response` as the one answer to its finding
/// under `## Plan responses`, as [`respond`] writes an item's. Where the
/// body has no such section it is added before `## Result`, which stays the
/// record's last section, where its author writes it.
pub(crate) fn respond_plan(body: &str, response: &PlanResponse) -> Option<String> {
    let finding = response.finding();
    let line = format!("- {finding}: {}", response.reply());
    let own = |text: &str| plan_response(text).is_ok_and(|read| read.finding() == finding);
    let read = |body: &str| answers(plan_responses(body), |read| read.finding() == finding);
    if read(body) == std::slice::from_ref(response) {
        return Some(body.to_string());
    }
    let block = format!("## {PLAN_RESPONSES}\n\n{line}");
    let written = match (section(body, 2, PLAN_RESPONSES), section(body, 2, "Result")) {
        (Some(lines), _) => put_line(body, lines, &line, own),
        (None, None) => at_end(body, &block),
        (None, Some(result)) => {
            // The heading is the line before the section's content.
            let before = &body[..offset(body, result)];
            let before = before.strip_suffix('\n').unwrap_or(before);
            let (head, tail) = body.split_at(before.rfind('\n').map_or(0, |at| at + 1));
            let gap = if head.is_empty() || head.ends_with("\n\n") {
                ""
            } else {
                "\n"
            };
            format!("{head}{gap}{block}\n\n{tail}")
        }
    };
    (read(&written) == std::slice::from_ref(response)).then_some(written)
}

/// The lines among `read` that are answers and `own`.
fn answers<T>(read: Vec<Result<T, String>>, own: impl Fn(&T) -> bool) -> Vec<T> {
    let read = read.into_iter().filter_map(Result::ok);
    read.filter(own).collect()
}

/// Where `content`, a slice of `body`, starts in it.
fn offset(body: &str, content: &str) -> usize {
    content.as_ptr() as usize - body.as_ptr() as usize
}

/// `body` with the section `block`, its heading first, added at its end.
fn at_end(body: &str, block: &str) -> String {
    let sep = if body.is_empty() || body.ends_with('\n') {
        ""
    } else {
        "\n"
    };
    format!("{body}{sep}\n{block}\n")
}

/// `body` with `line` as the one line of `content`, a section of it, that
/// `own` says is the line's to replace: in place of the first such line
/// outside a code fence, the others removed, or, where there is none, after
/// the section's last line that is not blank.
fn put_line(body: &str, content: &str, line: &str, own: impl Fn(&str) -> bool) -> String {
    let start = offset(body, content);
    let unfenced: Vec<usize> = unfenced_lines(content)
        .into_iter()
        .map(|(at, _)| at)
        .collect();
    let mut written = body[..start].to_string();
    let (mut at, mut placed) = (0, false);
    for raw in content.split_inclusive('\n') {
        let text = raw.trim_end_matches('\n');
        let replaced = unfenced.contains(&at) && own(text.trim_end());
        at += raw.len();
        match (replaced, placed) {
            (false, _) => written += raw,
            (true, false) => {
                written += line;
                written += &raw[text.len()..];
                placed = true;
            }
            (true, true) => {}
        }
    }
    if !placed {
        return add_block(body, content, line, false);
    }
    written + &body[start + content.len()..]
}

/// `body` with `block` in `content`, a section of it: on the line after
/// the section's last line that is not blank, after a blank line with
/// `gap`, or as the whole of a section that holds nothing.
fn add_block(body: &str, content: &str, block: &str, gap: bool) -> String {
    let start = offset(body, content);
    let kept = content.trim_end();
    if kept.is_empty() {
        let (head, rest) = (&body[..start], &body[start + content.len()..]);
        let line_end = if head.is_empty() || head.ends_with('\n') {
            ""
        } else {
            "\n"
        };
        let sep = if rest.is_empty() { "" } else { "\n" };
        return format!("{head}{line_end}\n{block}\n{sep}{rest}");
    }
    let gap = if gap { "\n" } else { "" };
    add_after(body, content, &format!("{gap}{block}"))
}

/// The non-blank lines of `text` outside fenced code blocks, where a
/// record's field lines are; an example in a fence is not a field.
fn fields(text: &str) -> Vec<&str> {
    unfenced_lines(text)
        .into_iter()
        .map(|(_, line)| line.trim_end())
        .filter(|line| !line.is_empty())
        .collect()
}

fn outcome(key: &str, value: &str) -> Result<Outcome, String> {
    match value {
        "defer" => Ok(Outcome::Defer),
        "no action" => Ok(Outcome::NoAction),
        other => Err(format!("`{key}: {other}` is not defer or no action")),
    }
}

fn set<T>(slot: &mut Option<T>, key: &str, value: T) -> Result<(), String> {
    if slot.replace(value).is_some() {
        return Err(format!("it has two {key} lines"));
    }
    Ok(())
}

/// The heading of an item's checklist: the boxes its implementer ticks
/// before review.
pub const CHECKLIST_HEADING: &str = "Ready for review";

/// The checklist's earlier heading, which records written before
/// `Ready for review` keep. It is read forever and never rewritten, so a
/// done item's bytes and an eval's replay of old commits stay as they were.
pub const LEGACY_CHECKLIST_HEADING: &str = "Done when";

/// Every level-2 section of `body` outside a fence whose heading is a
/// checklist heading, current or legacy, as (heading, content) in order.
/// An item validates with exactly one.
pub(crate) fn checklist_headings(body: &str) -> Vec<(&str, &str)> {
    sections(body, 2)
        .into_iter()
        .filter(|(heading, _)| [CHECKLIST_HEADING, LEGACY_CHECKLIST_HEADING].contains(heading))
        .collect()
}

/// The item's checklist section, as (heading, content): its
/// `## Ready for review`, else its legacy `## Done when`.
pub(crate) fn checklist_section(body: &str) -> Option<(&str, &str)> {
    let found = checklist_headings(body);
    let first = |wanted: &str| found.iter().copied().find(|(h, _)| *h == wanted);
    first(CHECKLIST_HEADING).or_else(|| first(LEGACY_CHECKLIST_HEADING))
}

/// The checklist of an item's [`checklist_section`]: each list line
/// outside a fenced code block that starts `[ ]` or `[x]`, as whether it is
/// ticked and its text. A line that wraps it, right under it, not blank and
/// neither a list line nor a heading, is part of its text, joined by a
/// space.
pub(crate) fn checklist(body: &str) -> Vec<(bool, String)> {
    let Some((_, content)) = checklist_section(body) else {
        return Vec::new();
    };
    let mut checks: Vec<(bool, String)> = Vec::new();
    // Whether the line read last is a check's or wraps one, and where the
    // line right under it starts; a fence between them ends the check.
    let (mut wrapping, mut under) = (false, None);
    for (start, line) in unfenced_lines(content) {
        let follows = under == Some(start);
        under = Some(start + line.len() + 1);
        if let Some(found) = check(line) {
            checks.push(found);
            wrapping = true;
            continue;
        }
        let text = line.trim();
        wrapping &= follows && !text.is_empty() && !listed(text) && !heading(text);
        if let (true, Some((_, last))) = (wrapping, checks.last_mut()) {
            if !last.is_empty() {
                last.push(' ');
            }
            last.push_str(text);
        }
    }
    checks
}

/// Whether `text`, trimmed, is a heading: one to six `#`, then a space or
/// nothing, as in `document.rs`. `#123` is text.
fn heading(text: &str) -> bool {
    let hashes = text.len() - text.trim_start_matches('#').len();
    (1..=6).contains(&hashes) && (text.len() == hashes || text[hashes..].starts_with(' '))
}

/// Whether `text`, trimmed, starts a list line: `-`, `*` or `+`, or a number
/// with `.` or `)`, each followed by a space.
fn listed(text: &str) -> bool {
    let numbered = text.trim_start_matches(|c: char| c.is_ascii_digit());
    let ordered =
        numbered.len() < text.len() && [". ", ") "].iter().any(|m| numbered.starts_with(m));
    ordered
        || ["- ", "* ", "+ "]
            .iter()
            .any(|marker| text.starts_with(marker))
}

fn check(line: &str) -> Option<(bool, String)> {
    let item = line.trim_start();
    let rest = ["- ", "* ", "+ "]
        .iter()
        .find_map(|marker| item.strip_prefix(marker))?;
    let (ticked, text) = if let Some(text) = rest.strip_prefix("[ ]") {
        (false, text)
    } else {
        let text = rest.strip_prefix("[x]").or(rest.strip_prefix("[X]"))?;
        (true, text)
    };
    (text.is_empty() || text.starts_with(' ')).then(|| (ticked, text.trim().to_string()))
}

/// Whether `## <heading>`, an item's Report or a mission's Result, holds a
/// line that is neither blank nor a heading. A line inside a fenced code
/// block, such as a transcript, counts.
pub(crate) fn written(body: &str, heading: &str) -> bool {
    let Some(report) = section(body, 2, heading) else {
        return false;
    };
    let written = report
        .lines()
        .filter(|line| !line.trim().is_empty())
        .count();
    let headings = unfenced_lines(report)
        .into_iter()
        .filter(|(_, line)| {
            let hashes = line.len() - line.trim_start_matches('#').len();
            (1..=6).contains(&hashes) && (line.len() == hashes || line[hashes..].starts_with(' '))
        })
        .count();
    written > headings
}

/// Why a record was dropped: the first line under its `## <heading>`, an
/// item's Report or a mission's Result, when that line starts `Dropped: `.
pub(crate) fn dropped<'a>(body: &'a str, heading: &str) -> Option<&'a str> {
    let first = section(body, 2, heading)?
        .lines()
        .find(|line| !line.trim().is_empty())?;
    first.strip_prefix("Dropped: ").map(str::trim)
}

/// `body` with `text` as the first lines under its `## <heading>`, before
/// any other text or subsection, or under that heading added at its end.
pub fn put_first(body: &str, heading: &str, text: &str) -> String {
    let text = text.trim();
    let Some(content) = section(body, 2, heading) else {
        return at_end(body, &format!("## {heading}\n\n{text}"));
    };
    // The content is a slice of the body, starting after the heading's line.
    let (head, rest) = body.split_at(offset(body, content));
    let head = if head.ends_with('\n') {
        head.to_string()
    } else {
        format!("{head}\n")
    };
    let rest = rest.trim_start_matches('\n');
    let sep = if rest.is_empty() { "" } else { "\n" };
    format!("{head}\n{text}\n{sep}{rest}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_checklist_outside_fences() {
        let body = "## Done when\n\n- [ ] One\n  wrapped\n* [x] Two\n  - [X] Nested\n- [ ]\n\
                    - [-] Not a box\n- [ ]x glued\n```\n- [ ] In a fence\n```\n## Report\n- [ ] Elsewhere\n";
        assert_eq!(
            checklist(body),
            [
                (false, "One wrapped".to_string()),
                (true, "Two".to_string()),
                (true, "Nested".to_string()),
                (false, String::new()),
            ]
        );
        assert!(checklist("## Goal\n- [ ] x\n").is_empty());
    }

    #[test]
    fn the_checklist_is_read_under_either_heading_and_never_from_a_fence() {
        let legacy = "## Goal\ng\n\n## Done when\n\n- [x] One\n- [ ] Two\n";
        let current = legacy.replace("## Done when", "## Ready for review");
        let expected = [(true, "One".to_string()), (false, "Two".to_string())];
        assert_eq!(checklist(legacy), expected);
        assert_eq!(checklist(&current), expected);
        assert_eq!(checklist_section(legacy).unwrap().0, "Done when");
        assert_eq!(checklist_section(&current).unwrap().0, "Ready for review");

        // A heading in a fence is text, and a level-3 heading is no section.
        let fenced =
            "## Goal\n```\n## Ready for review\n- [ ] Fenced\n```\n### Done when\n- [ ] Deep\n";
        assert!(checklist_headings(fenced).is_empty());
        assert!(checklist(fenced).is_empty());

        // With both, which validation refuses, `Ready for review` is read.
        let both = "## Done when\n- [ ] Old\n## Ready for review\n- [x] New\n";
        assert_eq!(
            checklist_headings(both)
                .iter()
                .map(|(h, _)| *h)
                .collect::<Vec<_>>(),
            ["Done when", "Ready for review"]
        );
        assert_eq!(checklist(both), [(true, "New".to_string())]);
    }

    #[test]
    fn a_done_when_line_wrapped_over_several_lines_is_read_whole() {
        let body = "## Done when\n\n- [ ] `slugify(\"a,  b\")` returns `a-b`,\n  and `slugify(\"--\")`\nreturns an empty slug.\n\
                    - [x] Next\n\n  after a blank line\n- [ ] Before a fence\n```\nfenced\n```\n  after it\n\
                    - [ ] Above a list\n  1. numbered\n- [ ] The output links to\n  #123 and explains the fix.\n\
                    - [ ] Above a heading\n### Notes\n";
        assert_eq!(
            checklist(body),
            [
                (
                    false,
                    "`slugify(\"a,  b\")` returns `a-b`, and `slugify(\"--\")` returns an empty slug."
                        .to_string()
                ),
                (true, "Next".to_string()),
                (false, "Before a fence".to_string()),
                (false, "Above a list".to_string()),
                (
                    false,
                    "The output links to #123 and explains the fix.".to_string()
                ),
                (false, "Above a heading".to_string()),
            ]
        );
    }

    #[test]
    fn a_report_is_written_when_it_holds_more_than_headings() {
        let report_written = |body| written(body, "Report");
        assert!(!report_written("## Goal\ng\n"));
        assert!(!report_written(
            "## Report\n\n### Validation\n\n### Responses\n\n## Next\nx\n"
        ));
        assert!(report_written("## Report\nDone.\n"));
        assert!(report_written(
            "## Report\n### Validation\n```\n# a shell comment\n```\n"
        ));
        assert!(report_written("## Report\n#hashtag is text\n"));
    }

    #[test]
    fn a_question_written_before_escalate_was_removed_reads_back_and_takes_an_answer() {
        let path = Path::new("item.md");
        let finding: FindingName = "1-aaaa.1".parse().unwrap();
        let by = Thread("d1".into());
        let body = "## Goal\ng\n\n## Decisions\n\n### 2026-11-09: Old?\n\nAnswer by d0: Yes.\n\n\
                    ### 2026-11-10: Why?\n\nFinding: 1-aaaa.1\n\n### 2026-11-10: And?\n\n## Report\nr\n";
        let read = decisions(path, body).unwrap();
        assert_eq!(read.len(), 3);
        assert_eq!(read[0].answer.as_ref().unwrap().text, "Yes.");
        assert_eq!(read[1].question, "2026-11-10: Why?");
        assert_eq!(read[1].finding.as_ref(), Some(&finding));
        assert!(read[1..].iter().all(|d| d.answer.is_none()));
        assert_eq!(read[2].finding, None);

        let answered = answer(body, 1, &by, "Not now.", Some(Outcome::Defer)).unwrap();
        let answered = answer(&answered, 2, &by, "Yes.", None).unwrap();
        assert!(answered.ends_with("## Report\nr\n"));
        let read = decisions(path, &answered).unwrap();
        assert_eq!(read[1].answer.as_ref().unwrap().text, "Not now.");
        assert_eq!(read[1].outcome, Some(Outcome::Defer));
        assert_eq!(read[2].answer.as_ref().unwrap().by, by);
        assert_eq!(read[2].outcome, None);
        assert_eq!(answer(&answered, 3, &by, "x", None), None);
        assert_eq!(
            answer(
                "## Decisions\n\n### Q\n\nFinding: 1-aaaa.1\n\n### R\n",
                0,
                &by,
                "No.",
                Some(Outcome::NoAction)
            )
            .unwrap(),
            "## Decisions\n\n### Q\n\nFinding: 1-aaaa.1\nAnswer by d1: No.\nOutcome: no action\n\n### R\n"
        );
    }

    #[test]
    fn a_kept_finding_lowered_below_fix_now_reads_only_with_a_reason() {
        let review = "2-bbbb".parse().unwrap();
        let read = |body: &str| findings(Path::new("r.md"), &review, body);
        let carried = "## Finding 1: One\nRecommendation: defer\nWas: 1-aaaa.1\nResponse: rebutted: no\nNow: kept\n<!-- Set Now: to fixed, withdrawn or kept. -->\n";
        assert!(read(carried).unwrap_err().message.contains("says why"));
        let fenced = format!("{carried}```\nwhy\n```\n");
        assert!(read(&fenced).is_err());
        for (recommendation, said) in [
            ("defer", Recommendation::Defer),
            ("no action", Recommendation::NoAction),
        ] {
            let body = carried.replace("defer", recommendation)
                + "Real, but it belongs to the next item.\n";
            let found = read(&body).unwrap();
            assert_eq!(found[0].recommendation, said);
            assert_eq!(found[0].now, Some(Now::Kept));
        }
        // A comment of several lines is no reason, and prose after it is.
        let multiline = carried.replace(
            "<!-- Set Now: to fixed, withdrawn or kept. -->",
            "<!--\nSet Now: to fixed, withdrawn or kept.\n-->",
        );
        assert!(read(&multiline).is_err());
        assert!(read(&format!("{carried}<!-- never closed\nwhy\n")).is_err());
        assert!(read(&format!("{multiline}Not for this item.\n")).is_ok());
        // Withdrawn or fixed needs no reason, at any recommendation.
        let withdrawn = carried.replace("Now: kept", "Now: withdrawn");
        assert_eq!(read(&withdrawn).unwrap()[0].now, Some(Now::Withdrawn));
    }

    #[test]
    fn an_identity_holding_a_slash_reads_back_whole_from_each_line_that_names_one() {
        let by = Thread("t3-root/codex-child".into());
        let path = Path::new("item.md");
        // `Answer by <thread>: <answer>`.
        let asked = "## Goal\ng\n\n## Decisions\n\n### 2026-11-11: Why?\n";
        let answered = answer(asked, 0, &by, "Because: reasons.", None).unwrap();
        let read = decisions(path, &answered).unwrap();
        let answer = read[0].answer.as_ref().unwrap();
        assert_eq!(
            (&answer.by, answer.text.as_str()),
            (&by, "Because: reasons.")
        );
        // `Taken: <item> by <thread>` and `Dropped by <thread>: <reason>`.
        let review = "1-aaaa".parse().unwrap();
        let body = "## Finding 1: One\nRecommendation: defer\n";
        for settlement in [
            Settlement::Taken {
                item: "demo-x1y2".into(),
                by: by.clone(),
            },
            Settlement::Dropped {
                by: by.clone(),
                reason: "gone: for good".into(),
            },
        ] {
            let settled = settle(body, 1, &settlement).unwrap();
            let read = findings(Path::new("r.md"), &review, &settled).unwrap();
            assert_eq!(read[0].settlement, Some(settlement), "{settled}");
        }
    }

    #[test]
    fn a_settlement_goes_right_after_the_recommendation_where_a_fence_cannot_hide_it() {
        let taken = Settlement::Taken {
            item: "demo-x1y2".into(),
            by: Thread("t9".into()),
        };
        let body = "## Summary\ns\n## Finding 1: One\n\nRecommendation: defer\n```\nopen fence\n## Finding 10: Ten\nRecommendation: defer";
        assert_eq!(
            settle(body, 1, &taken).unwrap(),
            "## Summary\ns\n## Finding 1: One\n\nRecommendation: defer\nTaken: demo-x1y2 by t9\n```\nopen fence\n## Finding 10: Ten\nRecommendation: defer"
        );
        let body =
            "## Finding 1: One\nRecommendation: fix now\n## Finding 10: Ten\nRecommendation: defer";
        let dropped = Settlement::Dropped {
            by: Thread("t9".into()),
            reason: "gone".into(),
        };
        let settled = settle(body, 10, &dropped).unwrap();
        assert!(settled.ends_with("Recommendation: defer\nDropped by t9: gone"));
        let review = "1-aaaa".parse().unwrap();
        let read = findings(Path::new("r.md"), &review, &settled).unwrap();
        assert_eq!(read[1].settlement, Some(dropped));
        assert_eq!(read[0].settlement, None);
        assert_eq!(settle(body, 2, &taken), None);
        // A heading whose number is spelt another way is not read as that
        // finding, so no name is listed that settling cannot find.
        for heading in ["## Finding 01: One", "## Finding +1: One"] {
            let body = format!("{heading}\nRecommendation: defer\n");
            assert!(
                findings(Path::new("r.md"), &review, &body).is_err(),
                "{heading}"
            );
        }
    }

    #[test]
    fn a_line_put_first_under_a_heading_is_read_back_as_the_drop_reason() {
        let put = |body| put_first(body, "Report", "Dropped: not needed");
        // Under a Report with text and a subsection, before both.
        let full = "\n## Goal\ng\n\n## Report\n\nIt half works.\n\n### Responses\n\n- 1-aaaa.1: fixed in abc1234\n\n## Decisions\n";
        assert_eq!(
            put(full),
            "\n## Goal\ng\n\n## Report\n\nDropped: not needed\n\nIt half works.\n\n### Responses\n\n- 1-aaaa.1: fixed in abc1234\n\n## Decisions\n"
        );
        // Under an empty Report, one that ends the body, and none at all.
        assert_eq!(
            put("## Report\n\n## Decisions\n"),
            "## Report\n\nDropped: not needed\n\n## Decisions\n"
        );
        assert_eq!(
            put("## Goal\n\n## Report"),
            "## Goal\n\n## Report\n\nDropped: not needed\n"
        );
        assert_eq!(
            put("\n## Goal\ng"),
            "\n## Goal\ng\n\n## Report\n\nDropped: not needed\n"
        );
        // A heading in a fence is text, so a section is added.
        assert_eq!(
            put("```\n## Report\n```\n"),
            "```\n## Report\n```\n\n## Report\n\nDropped: not needed\n"
        );
        for body in [full, "## Report\n\n## Decisions\n", "\n## Goal\ng"] {
            assert_eq!(dropped(&put(body), "Report"), Some("not needed"));
        }
        // Only the section's first line, and only under the heading named.
        assert_eq!(dropped(full, "Report"), None);
        assert_eq!(dropped("## Report\nx\nDropped: late\n", "Report"), None);
        assert_eq!(dropped("## Result\nDropped: why\n", "Report"), None);
        assert_eq!(dropped("## Result\nDropped: why\n", "Result"), Some("why"));
    }

    fn fixed(finding: &str, commit: &str) -> Response {
        Response::Fixed {
            finding: finding.parse().unwrap(),
            commit: commit.into(),
        }
    }

    fn declined(finding: &str, reason: &str) -> PlanResponse {
        PlanResponse::Declined {
            finding: finding.parse().unwrap(),
            reason: reason.into(),
        }
    }

    #[test]
    fn an_answer_is_added_under_responses_wherever_the_report_stands() {
        let answer = fixed("1-aaaa.1", "abc1234");
        // No Report, an empty one, one with text, and one that another
        // section follows.
        assert_eq!(
            respond("\n## Goal\ng\n", &answer).unwrap(),
            "\n## Goal\ng\n\n## Report\n\n### Responses\n\n- 1-aaaa.1: fixed in abc1234\n"
        );
        assert_eq!(
            respond("## Report\n", &answer).unwrap(),
            "## Report\n\n### Responses\n\n- 1-aaaa.1: fixed in abc1234\n"
        );
        assert_eq!(
            respond("## Report\n\nIt works.\n\n## Decisions\n", &answer).unwrap(),
            "## Report\n\nIt works.\n\n### Responses\n\n- 1-aaaa.1: fixed in abc1234\n\n## Decisions\n"
        );
        // Under Responses that hold another finding's answer, after it.
        let other = "## Report\n\n### Responses\n\n- 1-aaaa.2: rebutted: it is so\n";
        assert_eq!(
            respond(other, &answer).unwrap(),
            format!("{other}- 1-aaaa.1: fixed in abc1234\n")
        );
        // Under an empty Responses.
        assert_eq!(
            respond("## Report\n\n### Responses\n", &answer).unwrap(),
            "## Report\n\n### Responses\n\n- 1-aaaa.1: fixed in abc1234\n"
        );
    }

    #[test]
    fn an_answer_replaces_its_findings_lines_that_read_and_no_other_line() {
        // A line that does not read, the finding answered twice, another
        // finding's answer, and text an author left there.
        let body = "## Report\n\nIt works.\n\n### Responses\n\n- 1-aaaa.2 fixed, more or less\n- 1-aaaa.1: fixed in abc1234\nA note.\n- 1-aaaa.3: not built: too large\n- 1-aaaa.1: rebutted: it is so\n\n## Decisions\n";
        let answer = Response::NotBuilt {
            finding: "1-aaaa.1".parse().unwrap(),
            reason: "a second brief is larger than the change".into(),
        };
        let written = respond(body, &answer).unwrap();
        assert_eq!(
            written,
            "## Report\n\nIt works.\n\n### Responses\n\n- 1-aaaa.2 fixed, more or less\n- 1-aaaa.1: not built: a second brief is larger than the change\nA note.\n- 1-aaaa.3: not built: too large\n\n## Decisions\n"
        );
        // The same answer again changes nothing, and the lines that do
        // not read are still reported.
        assert_eq!(respond(&written, &answer).unwrap(), written);
        let unread = responses(&written).into_iter().filter(Result::is_err);
        assert_eq!(unread.count(), 2);
    }

    #[test]
    fn the_one_answer_that_already_says_so_stays_as_it_was_written() {
        // Without the bullet, which the reader takes, and with spaces
        // after it.
        let item = "## Report\n\n### Responses\n\n1-aaaa.1: fixed in abc1234  \n";
        assert_eq!(respond(item, &fixed("1-aaaa.1", "abc1234")).unwrap(), item);
        let plan = "## Plan responses\n\n1-aaaa.1: declined: no\n\n## Result\n";
        assert_eq!(
            respond_plan(plan, &declined("1-aaaa.1", "no")).unwrap(),
            plan
        );
        // Another answer is written the tool's way, in its place.
        assert_eq!(
            respond(item, &fixed("1-aaaa.1", "def5678")).unwrap(),
            "## Report\n\n### Responses\n\n- 1-aaaa.1: fixed in def5678\n"
        );
        // And so is the same answer where the record gives it twice.
        let twice = "## Plan responses\n\n1-aaaa.1: declined: no\n1-aaaa.1: declined: no\n";
        assert_eq!(
            respond_plan(twice, &declined("1-aaaa.1", "no")).unwrap(),
            "## Plan responses\n\n- 1-aaaa.1: declined: no\n"
        );
    }

    #[test]
    fn an_answer_that_would_not_read_back_is_not_written() {
        // Under a fence that is never closed the line would be text.
        let fenced = "## Report\n\n### Responses\n\n```\nan example\n";
        assert_eq!(respond(fenced, &fixed("1-aaaa.1", "abc1234")), None);
        // A second line would be a line of its own.
        let two = Response::Rebutted {
            finding: "1-aaaa.1".parse().unwrap(),
            fact: "it is so\n- 1-aaaa.2: fixed in abc1234".into(),
        };
        assert_eq!(respond("## Report\n", &two), None);
        let fenced = "## Plan responses\n\n```\nan example\n";
        assert_eq!(respond_plan(fenced, &declined("1-aaaa.1", "no")), None);
    }

    #[test]
    fn a_plan_answer_has_a_section_of_its_own_before_the_result() {
        let answer = declined("1-aaaa.1", "the plan sizes it already");
        let line = "- 1-aaaa.1: declined: the plan sizes it already\n";
        // A new mission ends with an empty Result, which stays last.
        let new = "\n## Outcome\n\nGreetings.\n\n## Authority\n\n## Result\n";
        let written = respond_plan(new, &answer).unwrap();
        assert_eq!(
            written,
            format!("\n## Outcome\n\nGreetings.\n\n## Authority\n\n## Plan responses\n\n{line}\n## Result\n")
        );
        // The plan's sections hold what they held, so an answer is no
        // change to the plan.
        for heading in ["Outcome", "Authority"] {
            let held = |body| section(body, 2, heading).map(str::trim);
            assert_eq!(held(&written), held(new));
        }
        // One with no Result takes the section at its end.
        let bare = respond_plan("\n## Outcome\n\nGreetings.\n", &answer).unwrap();
        assert_eq!(
            bare,
            format!("\n## Outcome\n\nGreetings.\n\n## Plan responses\n\n{line}")
        );
        // A Result that is the body's first line.
        assert_eq!(
            respond_plan("## Result\n", &answer).unwrap(),
            format!("## Plan responses\n\n{line}\n## Result\n")
        );
        // A binary from before the section reads a mission's Result with
        // `written`, as this one does: in neither layout is it written.
        for body in [&written, &bare] {
            assert!(!super::written(body, "Result"), "{body}");
            assert_eq!(plan_responses(body), [Ok(answer.clone())]);
        }
        // A written Result stays as it is, and is still the one written.
        let closed = "\n## Outcome\n\nGreetings.\n\n## Result\n\nIt greets.\n";
        let written = respond_plan(closed, &answer).unwrap();
        assert!(written.ends_with(&format!("{line}\n## Result\n\nIt greets.\n")));
        assert_eq!(section(&written, 2, "Result"), Some("\nIt greets.\n"));
    }

    #[test]
    fn a_plan_answer_replaces_its_own_line_beside_one_that_does_not_read() {
        let body = "## Plan responses\n\n- 1-aaaa.2 declined, more or less\n- 1-aaaa.1: fixed in abc1234\n- 1-aaaa.3: rebutted: an item's form\n\n## Result\n";
        let answer = declined("1-aaaa.1", "no");
        let written = respond_plan(body, &answer).unwrap();
        assert_eq!(
            written,
            "## Plan responses\n\n- 1-aaaa.2 declined, more or less\n- 1-aaaa.1: declined: no\n- 1-aaaa.3: rebutted: an item's form\n\n## Result\n"
        );
        assert_eq!(respond_plan(&written, &answer).unwrap(), written);
        // Each line reads or says why not, so one bad line hides no other.
        let read = plan_responses(&written);
        assert_eq!(read[1], Ok(answer));
        assert_eq!(
            read[0],
            Err("`- 1-aaaa.2 declined, more or less` is not `<finding>: fixed in <commit>` or `<finding>: declined: <reason>`".to_string())
        );
        assert!(read[2].is_err(), "{:?}", read[2]);
        // Under `## Result` a line is no plan answer.
        assert_eq!(
            plan_responses("## Result\n\n- 1-aaaa.1: declined: no\n"),
            []
        );
    }
}
