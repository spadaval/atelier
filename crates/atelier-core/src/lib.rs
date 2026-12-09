//! The tracker, which the `atelier` command and the Desk call: Atelier's
//! domain values in [`model`], which does no I/O, and its record files in
//! [`records`].
//!
//! Atelier's use cases: who is calling, the action table, which record of an
//! item counts, what `status` shows, the disagreements the records hold,
//! and the actions a program such as the Desk calls as functions, such as
//! a mission's `drop`, over a repository opened by path ([`Repo::open`]). Each returns what it did, or a refusal, as
//! data; a [`Skip`] made for the invocation passes the rules its reason
//! covers.

pub mod actions;
pub mod components;
pub mod conditional;
mod disputed;
pub mod footprint;
pub mod forge;
pub mod git;
mod identity;
pub mod log;
pub mod model;
mod pace;
pub mod plan;
mod post_approval;
pub mod records;
pub mod repo;
mod review;
pub mod say;
mod show;
mod skip;
pub mod summary;
mod view;
mod work;

pub use disputed::{
    disputes, not_built, rebuttals, split_rounds, Disputes, Judged, NotBuilt, Rebuttal, SplitRound,
};
pub use identity::identity;
pub use log::{history, history_until, Happened, History, Logged, Move, PassedOver};
pub use pace::{pace, Pace};
pub use plan::Done;
pub use post_approval::{post_approval, PostApproval};
pub use repo::{Links, Repo, Walked};
pub use review::{answer, carried, carried_plan, waits_on_lead, Carried};
pub use show::{annotate, annotate_all, item_view, mission_view, ItemView, MissionView};
pub use skip::{refused, Refused, Skip, VARIABLE as SKIP_VARIABLE};
pub use summary::{summarize, Summary};
pub use view::{
    entries, entry, mark, overview, unreached, Branch, Entry, Located, Overview, ReadFrom, Record,
};
pub use work::{
    in_progress, items_of, list, narrows_item, narrows_mission, Filter, Group, LIFECYCLE,
    NEEDS_HUMAN,
};
