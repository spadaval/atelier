//! What the item branch changed after its approving review, beyond what
//! merging the base would have brought in.

use crate::actions::approval;
use crate::components::{self, Touched};
use crate::model::Status;
use crate::records::ItemDir;
use crate::repo::item_dir;
use crate::{git, Repo};
use anyhow::{ensure, Context, Result};
use std::path::Path;

/// The net changes since the approving review. Conflicts in the virtual
/// merge have no clean baseline and are listed separately.
#[derive(Debug, PartialEq, Eq)]
pub enum PostApproval {
    Compared {
        changed: Vec<String>,
        conflicts: Vec<String>,
        /// The components `changed` touches that the approved change did
        /// not, where the base sets `components = true`, or why they could
        /// not be read. It never stops a merge.
        entered: Result<Vec<Touched>, String>,
    },
    Unavailable(String),
}

/// Compare the approving review with the committed branch `head`. For
/// an item read from the base (`None`), recover the two tips at landing.
pub fn post_approval(repo: &Repo, item: &ItemDir, head: Option<&str>) -> Option<PostApproval> {
    if !matches!(item.item.status, Status::Approved | Status::Done) {
        return None;
    }
    let review = approval(item)?;
    let id = &item.item.id;
    let reviewed = &review.review.commit;
    let result = match head {
        Some(head) => compare(&repo.root, id, reviewed, &repo.base_tip, head),
        None => {
            let path = format!("{}/reviews/{}.md", item_dir(id), review.name);
            landing_parents(repo, &path)
                .and_then(|(base, head)| compare(&repo.root, id, reviewed, &base, &head))
        }
    };
    Some(result.unwrap_or_else(|error| PostApproval::Unavailable(format!("{error:#}"))))
}

/// The approving review first entered the base in the item's merge.
/// Follow the base's first parents so a later settlement or base edit
/// cannot move either end of the comparison.
fn landing_parents(repo: &Repo, review_path: &str) -> Result<(String, String)> {
    let additions = git::run(
        &repo.root,
        &[
            "log",
            "--first-parent",
            "--no-renames",
            "--diff-filter=A",
            "--format=%H %P",
            &repo.base_tip,
            "--",
            review_path,
        ],
    )?;
    // A later removal and restoration of the review is another addition.
    let landing: Vec<_> = additions
        .lines()
        .next_back()
        .unwrap_or_default()
        .split_whitespace()
        .collect();
    let [_, base, head] = landing.as_slice() else {
        anyhow::bail!("the landing merge parents for {review_path} are unavailable");
    };
    Ok((base.to_string(), head.to_string()))
}

fn compare(root: &Path, id: &str, reviewed: &str, base: &str, head: &str) -> Result<PostApproval> {
    let reviewed = git::resolve_commit(root, reviewed)?
        .with_context(|| format!("cannot trace reviewed commit {reviewed} in this clone"))?;
    ensure!(
        git::is_ancestor(root, &reviewed, head)?,
        "reviewed commit {reviewed} is outside the available history of {head}"
    );
    let incorporated = git::run(root, &["merge-base", base, head])
        .context("cannot find the base commit incorporated by the item")?;
    let merged = git::merge_tree(root, &reviewed, &incorporated)?;
    let own = format!("{}/", item_dir(id));
    let mut conflicts = match merged.conflicts {
        Some(paths) if paths.is_empty() => {
            anyhow::bail!("the virtual merge conflicted without identifying the affected paths")
        }
        paths => paths.unwrap_or_default(),
    };
    conflicts.retain(|path| !path.starts_with(&own));
    let mut changed = git::changed(root, &merged.tree, head)?;
    changed.retain(|path| !path.starts_with(&own) && !conflicts.contains(path));
    let entered = components::entered(root, base, &reviewed, head, &changed)
        .map_err(|error| format!("{error:#}"));
    Ok(PostApproval::Compared {
        changed,
        conflicts,
        entered,
    })
}
