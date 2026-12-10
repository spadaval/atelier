use crate::model::{
    Config, Decision, Finding, Item, Mission, PlanResponse, Response, Review, ReviewName,
    Settlement,
};
use crate::records::{body, document, ids, Problem};
use serde::de::DeserializeOwned;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

/// A checkout's `.atelier/` directory: `config.toml`,
/// `missions/<id>/mission.md`, and `items/<id>/item.md` with its
/// `reviews/<round>-<suffix>.md`.
pub struct Store {
    root: PathBuf,
}

/// An item record and its reviews, oldest round first.
#[derive(Debug, Clone)]
pub struct ItemDir {
    pub path: PathBuf,
    pub item: Item,
    pub reviews: Vec<ReviewFile>,
}

/// A mission record and its plan reviews, oldest round first. The other
/// files of its directory are planning documents with no required shape,
/// and are not read.
#[derive(Debug, Clone)]
pub struct MissionDir {
    pub path: PathBuf,
    pub mission: Mission,
    pub reviews: Vec<ReviewFile>,
}

#[derive(Debug, Clone)]
pub struct ReviewFile {
    pub path: PathBuf,
    pub name: ReviewName,
    pub review: Review,
}

impl Store {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Store { root: root.into() }
    }

    pub fn config(&self) -> Result<Config, Problem> {
        let path = self.root.join("config.toml");
        parse_config(&path, &read(&path)?)
    }

    pub fn item(&self, id: &str) -> Result<ItemDir, Problem> {
        let dir = self.item_dir(id);
        let path = dir.join("item.md");
        let item = parse_item(&path, &read(&path)?)?;
        let reviews = self.reviews(&dir.join("reviews"))?;
        Ok(ItemDir {
            path,
            item,
            reviews,
        })
    }

    /// Every item, by ID.
    pub fn items(&self) -> Result<Vec<ItemDir>, Problem> {
        self.ids("items")?.iter().map(|id| self.item(id)).collect()
    }

    pub fn mission(&self, id: &str) -> Result<MissionDir, Problem> {
        let path = self.mission_path(id);
        let mission = parse_mission(&path, &read(&path)?)?;
        let reviews = self.reviews(&self.root.join("missions").join(id).join("reviews"))?;
        Ok(MissionDir {
            path,
            mission,
            reviews,
        })
    }

    /// Every mission, by ID.
    pub fn missions(&self) -> Result<Vec<MissionDir>, Problem> {
        self.ids("missions")?
            .iter()
            .map(|id| self.mission(id))
            .collect()
    }

    /// The names of the directories under `kind`, `items` or `missions`,
    /// sorted.
    pub fn ids(&self, kind: &str) -> Result<Vec<String>, Problem> {
        let mut ids = Vec::new();
        for path in entries(&self.root.join(kind))? {
            if path.is_dir() {
                ids.push(
                    path.file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned(),
                );
            }
        }
        ids.sort();
        Ok(ids)
    }

    /// Writes `item`, leaving a file that already reads as it untouched, so
    /// a command that changes nothing never respells an old status.
    pub fn write_item(&self, item: &Item) -> io::Result<()> {
        let dir = self.item_dir(&item.id);
        let path = dir.join("item.md");
        if unchanged(&path, item, parse_item) {
            return Ok(());
        }
        fs::create_dir_all(&dir)?;
        fs::write(path, render_item(item))
    }

    pub fn write_mission(&self, mission: &Mission) -> io::Result<()> {
        let path = self.mission_path(&mission.id);
        if unchanged(&path, mission, parse_mission) {
            return Ok(());
        }
        fs::create_dir_all(path.parent().expect("a mission's file is in its directory"))?;
        fs::write(path, render_mission(mission))
    }

    fn item_dir(&self, id: &str) -> PathBuf {
        self.root.join("items").join(id)
    }

    fn mission_path(&self, id: &str) -> PathBuf {
        self.root.join("missions").join(id).join("mission.md")
    }

    fn reviews(&self, dir: &Path) -> Result<Vec<ReviewFile>, Problem> {
        let mut reviews = Vec::new();
        for path in entries(dir)? {
            let Some(stem) = path
                .file_name()
                .unwrap_or_default()
                .to_str()
                .and_then(|n| n.strip_suffix(".md"))
                .map(str::to_owned)
            else {
                continue;
            };
            let text = read(&path)?;
            reviews.push(review_file(path, &stem, &text)?);
        }
        reviews.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(reviews)
    }
}

/// Writes a new review into `reviews/` of the item or mission directory
/// `dir`, under a file name no other review of its round has, and returns
/// that name.
pub fn create_review(dir: &Path, review: &Review) -> io::Result<ReviewName> {
    let dir = dir.join("reviews");
    fs::create_dir_all(&dir)?;
    for _ in 0..ids::MAX_ALLOC_ATTEMPTS {
        let name = ReviewName {
            round: review.round,
            suffix: ids::random_suffix()?,
        };
        let file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(dir.join(format!("{name}.md")));
        match file {
            Ok(mut file) => {
                file.write_all(render_review(review).as_bytes())?;
                return Ok(name);
            }
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::other("no free review file name"))
}

/// A review read from the file at `path`, whose name without `.md` is
/// `stem`.
pub(crate) fn review_file(path: PathBuf, stem: &str, text: &str) -> Result<ReviewFile, Problem> {
    let name = stem
        .parse()
        .map_err(|message| Problem::new(&path, "file name", message))?;
    let review = parse_review(&path, text)?;
    Ok(ReviewFile { path, name, review })
}

impl ItemDir {
    /// Each line of the item's checklist, under `## Ready for review` or a
    /// legacy record's `## Done when`: whether it is ticked, and its text.
    pub fn done_when(&self) -> Vec<(bool, String)> {
        body::checklist(&self.item.body)
    }

    /// The item's checklist section, as its heading and content: under
    /// `## Ready for review`, or `## Done when` in a legacy record, which
    /// is read as written and never rewritten.
    pub fn checklist_section(&self) -> Option<(&str, &str)> {
        body::checklist_section(&self.item.body)
    }

    /// The content under the item's `## <heading>`, if it has one.
    pub fn section(&self, heading: &str) -> Option<&str> {
        body::section(&self.item.body, 2, heading)
    }

    /// Whether `## Report` holds anything besides headings and blank lines.
    pub fn report_written(&self) -> bool {
        body::written(&self.item.body, "Report")
    }

    /// Why the item was dropped, from the `Dropped:` line `drop` writes
    /// first under `## Report`.
    pub fn dropped(&self) -> Option<&str> {
        body::dropped(&self.item.body, "Report")
    }

    /// Every finding of every review, oldest round first.
    pub fn findings(&self) -> Result<Vec<Finding>, Problem> {
        findings(&self.reviews)
    }

    pub fn decisions(&self) -> Result<Vec<Decision>, Problem> {
        body::decisions(&self.path, &self.item.body)
    }

    /// The lines of `### Responses` that read; [`ItemDir::malformed_responses`]
    /// has the others.
    pub fn responses(&self) -> Vec<Response> {
        let lines = body::responses(&self.item.body);
        lines.into_iter().filter_map(Result::ok).collect()
    }

    /// A problem for each line of `### Responses` that is no response.
    pub fn malformed_responses(&self) -> Vec<Problem> {
        body::responses(&self.item.body)
            .into_iter()
            .filter_map(Result::err)
            .map(|message| Problem::new(&self.path, "Responses", message))
            .collect()
    }

    /// Writes `response` into the body as the one answer to its finding,
    /// under `### Responses` in the Report, leaving every other line as it
    /// is; false, with nothing changed, when it would not read back.
    pub fn respond(&mut self, response: &Response) -> bool {
        let written = body::respond(&self.item.body, response);
        written.map(|body| self.item.body = body).is_some()
    }

    /// The fix-now findings no later round or decision has closed, nor
    /// a merge that met them as conditions of a conditional approval
    /// ([`crate::conditional::discharged`]).
    pub fn open_findings(&self) -> Result<Vec<Finding>, Problem> {
        let findings = self.findings()?;
        let decisions = self.decisions()?;
        let discharged = crate::conditional::discharged(self)?;
        Ok(findings
            .iter()
            .filter(|f| crate::model::is_open(f, &findings, &decisions))
            .filter(|f| !discharged.iter().any(|(name, _)| *name == f.name))
            .cloned()
            .collect())
    }
}

impl MissionDir {
    /// The content under the mission's `## <heading>`, if it has one.
    pub fn section(&self, heading: &str) -> Option<&str> {
        body::section(&self.mission.body, 2, heading)
    }

    /// Whether `## Result` holds anything besides headings and blank lines.
    pub fn result_written(&self) -> bool {
        body::written(&self.mission.body, "Result")
    }

    /// Why the mission was dropped, from the `Dropped:` line `drop` writes
    /// first under `## Result`.
    pub fn dropped(&self) -> Option<&str> {
        body::dropped(&self.mission.body, "Result")
    }

    /// Every finding of every plan review, oldest round first.
    pub fn findings(&self) -> Result<Vec<Finding>, Problem> {
        findings(&self.reviews)
    }

    /// The lines of `## Plan responses` that read;
    /// [`MissionDir::malformed_responses`] has the others.
    pub fn responses(&self) -> Vec<PlanResponse> {
        let lines = body::plan_responses(&self.mission.body);
        lines.into_iter().filter_map(Result::ok).collect()
    }

    /// A problem for each line of `## Plan responses` that is no response.
    pub fn malformed_responses(&self) -> Vec<Problem> {
        body::plan_responses(&self.mission.body)
            .into_iter()
            .filter_map(Result::err)
            .map(|message| Problem::new(&self.path, body::PLAN_RESPONSES, message))
            .collect()
    }

    /// Writes `response` into the body as the one answer to its finding,
    /// under `## Plan responses`, leaving every other line as it is; false,
    /// with nothing changed, when it would not read back.
    pub fn respond(&mut self, response: &PlanResponse) -> bool {
        let written = body::respond_plan(&self.mission.body, response);
        written.map(|body| self.mission.body = body).is_some()
    }

    /// The findings of its plan reviews that a planner answers: each
    /// recommended fix now, but one that only records an earlier finding as
    /// fixed or withdrawn. What a later round makes of one takes it out of
    /// none: a round after the first advises, so the planner's answer to a
    /// finding is owed whatever a later reviewer said of it.
    pub fn answerable(&self) -> Result<Vec<Finding>, Problem> {
        let mut findings = self.findings()?;
        findings.retain(Finding::needs_plan_response);
        Ok(findings)
    }
}

fn findings(reviews: &[ReviewFile]) -> Result<Vec<Finding>, Problem> {
    let mut findings = Vec::new();
    for review in reviews {
        findings.extend(review.findings()?);
    }
    Ok(findings)
}

impl ReviewFile {
    /// Writes the review back to its file, whole or not at all: into a
    /// file beside it, which then replaces it, so a write that fails part
    /// way leaves the review as it was.
    pub fn write(&self) -> io::Result<()> {
        if unchanged(&self.path, &self.review, parse_review) {
            return Ok(());
        }
        let name = self.path.file_name().unwrap_or_default().to_string_lossy();
        let partial = self.path.with_file_name(format!(".{name}.partial"));
        let written = fs::write(&partial, render_review(&self.review))
            .and_then(|()| fs::rename(&partial, &self.path));
        if written.is_err() {
            let _ = fs::remove_file(&partial);
        }
        written
    }

    pub fn findings(&self) -> Result<Vec<Finding>, Problem> {
        body::findings(&self.path, &self.name, &self.review.body)
    }

    /// Records `settlement` in finding `number`, on the line after its
    /// Recommendation; false when the review has no such finding.
    pub fn settle(&mut self, number: u32, settlement: &Settlement) -> bool {
        match body::settle(&self.review.body, number, settlement) {
            Some(body) => {
                self.review.body = body;
                true
            }
            None => false,
        }
    }

    /// The text under the heading of finding `number`, as the reviewer
    /// wrote it.
    pub fn finding_text(&self, number: u32) -> Option<&str> {
        let prefix = format!("Finding {number}: ");
        document::sections(&self.review.body, 2)
            .into_iter()
            .find(|(heading, _)| heading.starts_with(&prefix))
            .map(|(_, content)| content)
    }
}

pub fn parse_item(path: &Path, text: &str) -> Result<Item, Problem> {
    let (mut item, body): (Item, _) = parse_front(path, text)?;
    item.body = body.to_string();
    Ok(item)
}

/// `draft` or `ready`, where that is how the item record `text` spells
/// `open`, as records from before 2026-11-22 do. Only `log` asks.
pub(crate) fn old_status(text: &str) -> Option<&'static str> {
    let (front_matter, _) = document::split(text)?;
    let front: serde_yaml::Value = serde_yaml::from_str(front_matter).ok()?;
    let status = front.get("status")?.as_str()?;
    ["draft", "ready"].into_iter().find(|old| *old == status)
}

pub fn render_item(item: &Item) -> String {
    document::normalize_markdown(&document::join(&yaml(item), &item.body))
}

pub fn parse_mission(path: &Path, text: &str) -> Result<Mission, Problem> {
    let (mut mission, body): (Mission, _) = parse_front(path, text)?;
    mission.body = body.to_string();
    Ok(mission)
}

pub fn render_mission(mission: &Mission) -> String {
    document::normalize_markdown(&document::join(&yaml(mission), &mission.body))
}

pub fn parse_review(path: &Path, text: &str) -> Result<Review, Problem> {
    let (mut review, body): (Review, _) = parse_front(path, text)?;
    review.body = body.to_string();
    Ok(review)
}

pub fn render_review(review: &Review) -> String {
    document::normalize_markdown(&document::join(&yaml(review), &review.body))
}

pub fn parse_config(path: &Path, text: &str) -> Result<Config, Problem> {
    let config: Config = toml::from_str(text).map_err(|error| {
        let line = error
            .span()
            .map(|span| text[..span.start].matches('\n').count() + 1)
            .unwrap_or(1);
        Problem::new(path, format!("line {line}"), error.message().to_string())
    })?;
    ids::validate_slug(&config.slug).map_err(|message| Problem::new(path, "slug", message))?;
    if let Some(prefix) = &config.branch_prefix {
        crate::model::validate_prefix(prefix)
            .map_err(|message| Problem::new(path, "branch_prefix", message))?;
    }
    let checks = crate::components::root_check_problems(&config.merge_checks);
    if let Some((field, message)) = checks.into_iter().next() {
        return Err(Problem::new(path, field, message));
    }
    Ok(config)
}

pub fn render_config(config: &Config) -> String {
    toml::to_string(config).expect("a config always serializes")
}

fn parse_front<'a, T: DeserializeOwned>(
    path: &Path,
    text: &'a str,
) -> Result<(T, &'a str), Problem> {
    let (front_matter, body) = document::split(text).ok_or_else(|| {
        Problem::new(
            path,
            "front matter",
            "the file does not start with front matter between `---` lines",
        )
    })?;
    let record = serde_yaml::from_str(front_matter)
        .map_err(|error| Problem::new(path, "front matter", error.to_string()))?;
    Ok((record, body))
}

/// Compare parsed records before rendering so a no-op preserves legacy bytes.
fn unchanged<T: PartialEq>(
    path: &Path,
    record: &T,
    parse: fn(&Path, &str) -> Result<T, Problem>,
) -> bool {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| parse(path, &text).ok())
        .as_ref()
        == Some(record)
}

fn yaml(record: &impl serde::Serialize) -> String {
    serde_yaml::to_string(record).expect("a record always serializes")
}

fn read(path: &Path) -> Result<String, Problem> {
    fs::read_to_string(path).map_err(|error| Problem::new(path, "", error.to_string()))
}

/// The entries of `dir`, or none when it does not exist.
fn entries(dir: &Path) -> Result<Vec<PathBuf>, Problem> {
    let listing = match fs::read_dir(dir) {
        Ok(listing) => listing,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(Problem::new(dir, "", error.to_string())),
    };
    listing
        .map(|entry| {
            entry
                .map(|e| e.path())
                .map_err(|error| Problem::new(dir, "", error.to_string()))
        })
        .collect()
}
