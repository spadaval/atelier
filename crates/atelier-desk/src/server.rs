//! The HTTP server: the reading routes, the actions and sessions, the `Host`
//! and app checks, the cache, and the built app's files.

use crate::api::{
    ActionRequest, ApiError, DisputedRepo, DisputedResponse, EmbedResponse, FetchMark, Hold,
    InboxRepo, InboxResponse, MissionPage, MissionRow, MissionState, MotionRepo, MotionResponse,
    PrMark, ProposedRepo, ProposedResponse, RepoSummary, ReposResponse, SessionRequest, Status,
    StopAction, ThreadsResponse, TiesResponse,
};
use crate::config::Config;
use crate::fetch::{self, Fetches};
use crate::news::News;
use crate::read::PrState;
use crate::stop::{self, Stopping};
use crate::threads::Threads;
use crate::{bounded, read, sessions};
use anyhow::Result;
use atelier_core::model::ForgeProvider;
use atelier_core::records::validate_id;
use atelier_core::{Repo, Skip};
use axum::extract::{Path as UrlPath, Query, Request, State};
use axum::http::{header, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use std::any::{Any, TypeId};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tower::ServiceExt;
use tower_http::services::{ServeDir, ServeFile};

mod views;

/// The header the Desk's app sends with an action or a session, with the
/// value `1`. A page of another site cannot send it without the browser
/// asking this server first, which it does not answer.
pub const APP_HEADER: &str = "x-atelier-desk";

/// How long a read of a mission's history may take.
const MISSION_HISTORY_LIMIT: Duration = Duration::from_secs(15);

/// A response kept with the commits it was read from.
type Slot = (Vec<String>, Arc<dyn Any + Send + Sync>);

pub struct Desk {
    config: Config,
    /// T3 Code's live threads, as last polled.
    pub threads: Arc<Threads>,
    /// What the Desk last fetched, and each forge's pull requests.
    pub fetches: Fetches,
    /// Plans proposed and merged, as the Desk saw them.
    pub news: News,
    /// By repository, route and the type kept, so that two readers of one
    /// route that keep different types never read each other's as missing.
    cache: Mutex<HashMap<(String, String, TypeId), Slot>>,
    /// Each repository's remote, as its configuration names it at
    /// `HEAD`, and whether its forge is GitHub's, by name.
    remotes: Mutex<HashMap<String, (Option<String>, bool)>>,
    /// How many responses were built rather than taken from the cache.
    pub built: AtomicUsize,
    /// Held while an action runs, so two actions never write at once.
    acting: Mutex<()>,
}

impl Desk {
    pub fn new(config: Config) -> Arc<Desk> {
        let state = config.state.clone();
        let notify = config.notify.as_ref().map(|n| n.command.clone());
        Arc::new(Desk {
            threads: Arc::new(Threads::new(config.t3.as_ref())),
            fetches: Fetches::new(config.fetch_seconds, config.gh.clone()),
            news: News::new(
                state.map(|dir| dir.join("news.json")),
                config.url.clone(),
                notify,
            ),
            config,
            cache: Mutex::default(),
            remotes: Mutex::default(),
            built: AtomicUsize::new(0),
            acting: Mutex::default(),
        })
    }

    /// Whether `name`, a host name without its port, is one this Desk
    /// answers to.
    fn answers_to(&self, name: &str) -> bool {
        self.config
            .hosts
            .iter()
            .any(|a| a.eq_ignore_ascii_case(name))
    }

    /// Runs `request`, under the configured caller.
    fn action(&self, request: ActionRequest) -> Result<crate::api::ActionResponse, Failure> {
        let ActionRequest::Stop(StopAction { repo, id, reason }) = request;
        checked(&id)?;
        let dir = self.served(&repo)?;
        let Some(state) = self.config.state.as_ref() else {
            return Ok(crate::api::ActionResponse::Refused {
                rules: Vec::new(),
                text: "The Desk's configuration names no state directory, where it keeps the clone it writes a stop in. Nothing changed.".into(),
                next: None,
            });
        };
        let _one = self.acting.lock().unwrap_or_else(|p| p.into_inner());
        let at = Stopping {
            served: &dir,
            name: &repo,
            state,
            caller: &self.config.caller,
            gh: &self.config.gh,
        };
        let acted = stop::stop(&at, &id, &reason).map_err(|e| Failure::Failed(format!("{e:#}")))?;
        // Its pull request is read again, so the page shows it closed. Until
        // then the last list, read before the drop was pushed, confirms
        // nothing about it (`Fetches::pr_state`).
        let (remote, github) = self.remote(&repo, &dir);
        self.fetches.fetch(&repo, &dir, remote.as_deref(), github);
        Ok(acted)
    }

    fn served(&self, name: &str) -> Result<std::path::PathBuf, Failure> {
        (self.config.repository(name))
            .ok_or_else(|| Failure::NotFound(format!("No repository {name} is served.")))
    }

    /// The remote of the repository `name` at `dir`, and whether its forge
    /// is GitHub's.
    fn remote(&self, name: &str, dir: &Path) -> (Option<String>, bool) {
        if let Some(known) = self.remotes.lock().unwrap().get(name) {
            return known.clone();
        }
        let skip = Skip::new(None);
        match read::open(dir, &self.config.caller, &skip) {
            Ok(repo) => self.remember(name, &repo),
            Err(_) => (None, false),
        }
    }

    fn remember(&self, name: &str, repo: &Repo) -> (Option<String>, bool) {
        let forge = repo.config.forge.as_ref();
        let github = forge.is_some_and(|f| f.provider == ForgeProvider::Github);
        let known = (fetch::remote_of(&repo.root, repo.remote()), github);
        (self.remotes.lock().unwrap()).insert(name.to_string(), known.clone());
        known
    }

    /// When the repository `name` at `dir` was last fetched.
    fn fetched(&self, name: &str, dir: &Path) -> FetchMark {
        let (remote, _) = self.remote(name, dir);
        self.fetches.mark(name, dir, remote.as_deref())
    }

    /// The branch name `shown`, a ref as the reader shows it, has on the
    /// remote, and the full ref it names here.
    fn branch_ref(&self, name: &str, dir: &Path, shown: &str) -> (String, String) {
        let (remote, _) = self.remote(name, dir);
        let on_remote = remote.and_then(|remote| {
            let branch = shown.strip_prefix(&format!("{remote}/"))?;
            Some((branch.to_string(), format!("refs/remotes/{shown}")))
        });
        on_remote.unwrap_or_else(|| (shown.to_string(), format!("refs/heads/{shown}")))
    }

    /// What the forge says of the pull request of the branch shown as
    /// `shown` in `name`, at that branch's tip now.
    fn pr_state(&self, name: &str, dir: &Path, shown: &str) -> PrState {
        let (branch, full) = self.branch_ref(name, dir, shown);
        let tip = atelier_core::git::run(dir, &["rev-parse", "--verify", "--quiet", &full]).ok();
        self.fetches.pr_state(name, &branch, tip.as_deref())
    }

    /// The pull request of the branch shown as `shown` in `name`, where
    /// the forge's last list has one.
    fn pull_request(&self, name: &str, dir: &Path, shown: &str) -> Option<PrMark> {
        let (branch, _) = self.branch_ref(name, dir, shown);
        self.fetches.pull_request(name, &branch)
    }

    /// `row`'s state with its pull request known.
    fn settle(&self, name: &str, dir: &Path, row: &mut MissionRow) {
        if let Some(branch) = row.branch.clone() {
            read::settle_state(row, &self.pr_state(name, dir, &branch));
        }
    }

    /// Fetches every repository served once, then looks for news.
    pub fn fetch_all(&self) {
        for (name, dir, duplicate) in self.config.repositories() {
            if duplicate.is_some() {
                continue;
            }
            let (remote, github) = self.remote(&name, &dir);
            if self.config.fetch_seconds > 0 {
                self.fetches.fetch(&name, &dir, remote.as_deref(), github);
            }
            let seen = self.read(&name, &dir, "plans", |r| read::plans(r).map(Some));
            if let Ok(Some(seen)) = seen {
                self.news.observe(&name, &seen);
            }
        }
    }

    /// The response for `route` of the repository `name` at `dir`, from the
    /// cache while the commits it was read from are unchanged, else from
    /// `build`; `None` when `build` finds nothing.
    fn read<T: Clone + Send + Sync + 'static>(
        &self,
        name: &str,
        dir: &Path,
        route: &str,
        build: impl FnOnce(&mut Repo) -> Result<Option<T>>,
    ) -> Result<Option<T>> {
        // A `Repo` is not `Send`, so it and its skip live in this call,
        // which runs on a blocking thread.
        let skip = Skip::new(None);
        let mut repo = read::open(dir, &self.config.caller, &skip)?;
        self.remember(name, &repo);
        let commits = read::commits(&repo)?;
        let slot = (name.to_string(), route.to_string(), TypeId::of::<T>());
        if let Some((at, kept)) = self.cache.lock().unwrap().get(&slot) {
            if *at == commits {
                return Ok(kept.downcast_ref::<T>().cloned());
            }
        }
        self.built.fetch_add(1, Ordering::Relaxed);
        let Some(built) = build(&mut repo)? else {
            return Ok(None);
        };
        let kept: Arc<dyn Any + Send + Sync> = Arc::new(built.clone());
        self.cache.lock().unwrap().insert(slot, (commits, kept));
        Ok(Some(built))
    }

    /// What each identity holds in the records of every repository
    /// served. A repository that does not read holds nothing here;
    /// `/api/repos` gives its error.
    fn holds(&self) -> Vec<(String, Hold)> {
        let mut holds = Vec::new();
        for (name, dir, duplicate) in self.config.repositories() {
            if duplicate.is_none() {
                holds.extend(self.repo_holds(&name, &dir));
            }
        }
        holds
    }

    fn repo_holds(&self, name: &str, dir: &Path) -> Vec<(String, Hold)> {
        let held = self.read(name, dir, "holds", |r| read::holds(r, name));
        held.ok().flatten().unwrap_or_default()
    }

    /// The index of every repository served, in the order the
    /// configuration gives them. A repository that does not read is left
    /// out; `/api/repos` gives its error.
    fn indexes(&self) -> Vec<read::Index> {
        let mut indexes = Vec::new();
        for (name, dir, duplicate) in self.config.repositories() {
            if duplicate.is_none() {
                let index = self.read(&name, &dir, "index", |r| read::index(r, &name));
                indexes.extend(index.ok().flatten());
            }
        }
        indexes
    }

    /// The response for `route` of the repository served as `name`.
    fn repo_route<T: Clone + Send + Sync + 'static>(
        &self,
        name: &str,
        route: &str,
        missing: impl FnOnce() -> String,
        build: impl FnOnce(&mut Repo) -> Result<Option<T>>,
    ) -> Result<T, Failure> {
        let dir = self.served(name)?;
        match self.read(name, &dir, route, build) {
            Ok(Some(found)) => Ok(found),
            Ok(None) => Err(Failure::NotFound(missing())),
            Err(error) => Err(Failure::Failed(format!("{error:#}"))),
        }
    }

    /// Mission `id`'s page as read from `repo`, and the branch the
    /// convention names for it: what its page and a planning session of it
    /// both read, and so keep once.
    fn mission_read(&self, repo: &str, id: &str) -> Result<(MissionPage, String), Failure> {
        let missing = || format!("No mission {id} is on the base or on a branch.");
        self.repo_route(repo, &format!("mission {id}"), missing, |r| {
            Ok(read::mission(r, id)?.map(|page| (page, r.branch_of(id))))
        })
    }

    /// One response per repository served, each from `build` or with the
    /// error that kept it from being read, made by `failed`.
    fn every<T: Clone + Send + Sync + 'static>(
        &self,
        route: &str,
        build: impl Fn(&mut Repo, &str) -> Result<Option<T>>,
        failed: impl Fn(&str, String) -> T,
        mut each: impl FnMut(&str, &Path, &mut T),
    ) -> Vec<T> {
        let mut found = Vec::new();
        for (name, dir, duplicate) in self.config.repositories() {
            let mut one = match duplicate {
                Some(error) => failed(&name, error),
                None => match self.read(&name, &dir, route, |r| build(r, &name)) {
                    Ok(Some(one)) => one,
                    Ok(None) => continue,
                    Err(error) => failed(&name, format!("{error:#}")),
                },
            };
            each(&name, &dir, &mut one);
            found.push(one);
        }
        found
    }
}

/// Fetches every repository on a thread of its own, every
/// `fetch_seconds`, from now until the process ends, telling the human of
/// news after each round; with `fetch_seconds` 0 it only looks for news,
/// every five minutes.
pub fn keep_fetching(desk: Arc<Desk>) {
    let every = match desk.config.fetch_seconds {
        0 => crate::config::FETCH_SECONDS,
        seconds => seconds,
    };
    std::thread::spawn(move || loop {
        desk.fetch_all();
        std::thread::sleep(std::time::Duration::from_secs(every));
    });
}

pub enum Failure {
    BadRequest(String),
    NotFound(String),
    Failed(String),
}

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        let (status, error) = match self {
            Failure::BadRequest(error) => (StatusCode::BAD_REQUEST, error),
            Failure::NotFound(error) => (StatusCode::NOT_FOUND, error),
            Failure::Failed(error) => (StatusCode::INTERNAL_SERVER_ERROR, error),
        };
        (status, Json(ApiError { error })).into_response()
    }
}

/// Runs `work` on a blocking thread and answers with its JSON.
async fn blocking<T: Serialize + Send + 'static>(
    work: impl FnOnce() -> Result<T, Failure> + Send + 'static,
) -> Response {
    match tokio::task::spawn_blocking(work).await {
        Ok(Ok(body)) => Json(body).into_response(),
        Ok(Err(failure)) => failure.into_response(),
        Err(error) => Failure::Failed(format!("the read failed: {error}")).into_response(),
    }
}

pub fn router(config: Config) -> Router {
    router_for(Desk::new(config))
}

pub fn router_for(desk: Arc<Desk>) -> Router {
    let api = Router::new()
        .route("/api/repos", get(repos))
        .route("/api/repos/{repo}/missions", get(missions))
        .route("/api/repos/{repo}/missions/{id}", get(mission))
        .route(
            "/api/repos/{repo}/missions/{id}/history",
            get(mission_history),
        )
        .route("/api/repos/{repo}/doc", get(doc))
        .route("/api/repos/{repo}/items/{id}", get(item))
        .route("/api/embed", get(embed))
        .route("/api/inbox", get(inbox))
        .route("/api/records/{id}", get(record))
        .route("/api/ties", get(ties))
        .route("/api/threads", get(threads))
        .route("/api/thread", get(views::thread))
        .route("/api/sidebar", get(views::sidebar))
        .route("/api/launch", get(views::launch))
        .route("/api/history", get(views::history))
        .route("/api/checks", get(views::checks))
        .route("/api/roadmap", get(views::roadmap))
        .route("/api/proposed", get(proposed))
        .route("/api/motion", get(motion))
        .route("/api/disputed", get(disputed))
        .merge(
            Router::new()
                .route("/api/action", post(action))
                .route("/api/sessions", post(session))
                .route_layer(middleware::from_fn_with_state(desk.clone(), from_the_app)),
        )
        .layer(middleware::from_fn(json_errors));
    api.fallback(app_file)
        .layer(middleware::from_fn_with_state(desk.clone(), allowed_host))
        .with_state(desk)
}

/// Any path no route takes: under `/api`, however it is spelled, a JSON
/// 404; elsewhere a file of the built app, or its `index.html` for a path
/// that names none, when an app is configured.
async fn app_file(State(desk): State<Arc<Desk>>, request: Request) -> Response {
    let path = request.uri().path();
    let app = desk.config.app.as_ref();
    match app.filter(|_| path != "/api" && !path.starts_with("/api/")) {
        Some(app) => {
            let index = ServeFile::new(app.join("index.html"));
            let files = ServeDir::new(app).fallback(index);
            match files.oneshot(request).await {
                Ok(response) => response.into_response(),
                Err(never) => match never {},
            }
        }
        None => Failure::NotFound("No such route.".into()).into_response(),
    }
}

/// Gives an error from the API's routes that is not JSON, such as axum's
/// own for a query that does not parse or a method a route does not take,
/// the `{error}` body every other error has, keeping its status and its
/// `Allow` header.
async fn json_errors(request: Request, next: Next) -> Response {
    let response = next.run(request).await;
    let content = response.headers().get(header::CONTENT_TYPE);
    let json = content.is_some_and(|c| c.as_bytes().starts_with(b"application/json"));
    if response.status().is_success() || json {
        return response;
    }
    let (parts, body) = response.into_parts();
    let text = axum::body::to_bytes(body, 64 * 1024)
        .await
        .unwrap_or_default();
    let error = match String::from_utf8_lossy(&text).trim() {
        "" => format!(
            "{}.",
            parts
                .status
                .canonical_reason()
                .unwrap_or("The request failed")
        ),
        text => text.to_string(),
    };
    let mut answer = (parts.status, Json(ApiError { error })).into_response();
    if let Some(allow) = parts.headers.get(header::ALLOW) {
        answer.headers_mut().insert(header::ALLOW, allow.clone());
    }
    answer
}

/// Refuses a request whose `Host` is not one the Desk answers to.
async fn allowed_host(State(desk): State<Arc<Desk>>, request: Request, next: Next) -> Response {
    let host = request.headers().get(header::HOST);
    let name = host.and_then(|host| host.to_str().ok()).map(host_name);
    if name.is_some_and(|name| desk.answers_to(name)) {
        return next.run(request).await;
    }
    let error = "This Desk does not answer to that host name.".to_string();
    (StatusCode::FORBIDDEN, Json(ApiError { error })).into_response()
}

/// Refuses an action or a session that does not come from the Desk's own
/// app: one without its header, or whose `Origin` is not a host the Desk
/// answers to.
async fn from_the_app(State(desk): State<Arc<Desk>>, request: Request, next: Next) -> Response {
    let headers = request.headers();
    let marked = headers.get(APP_HEADER).is_some_and(|value| value == "1");
    let origin = headers.get(header::ORIGIN).map(|origin| {
        let name = origin.to_str().ok().and_then(origin_host);
        name.is_some_and(|name| desk.answers_to(name))
    });
    if marked && origin != Some(false) {
        return next.run(request).await;
    }
    let error = format!(
        "Only the Desk's own app may act: a request needs the header {APP_HEADER}: 1, and an Origin, when it has one, that this Desk answers to."
    );
    (StatusCode::FORBIDDEN, Json(ApiError { error })).into_response()
}

/// The host name of an `Origin` such as `http://localhost:5173`, without
/// its port; `None` for one with no scheme, such as `null`.
fn origin_host(origin: &str) -> Option<&str> {
    let (_, rest) = origin.split_once("://")?;
    let authority = rest.split('/').next()?;
    (!authority.is_empty()).then(|| host_name(authority))
}

/// A `Host` header's name, without its port.
fn host_name(host: &str) -> &str {
    match host.strip_prefix('[') {
        Some(rest) => rest.find(']').map_or(host, |end| &host[..end + 2]),
        None => host.rsplit_once(':').map_or(host, |(name, _)| name),
    }
}

async fn repos(State(desk): State<Arc<Desk>>) -> Response {
    blocking(move || {
        let repos = desk.every(
            "summary",
            read::summary,
            |name, error| RepoSummary {
                name: name.to_string(),
                path: desk
                    .config
                    .repository(name)
                    .map(|dir| dir.display().to_string())
                    .unwrap_or_default(),
                error: Some(error),
                ..RepoSummary::default()
            },
            |name, dir, summary| {
                summary.fetched = desk.fetched(name, dir);
                summary.identity = fetch::origin_identity(dir);
            },
        );
        Ok(ReposResponse {
            repos,
            built_from: crate::BUILT_FROM.into(),
            caller: desk.config.caller.clone(),
        })
    })
    .await
}

/// `GET /api/embed`: the origins that may frame the Desk.
async fn embed(State(desk): State<Arc<Desk>>) -> Response {
    Json(EmbedResponse {
        origins: desk.config.embed_origins.clone(),
    })
    .into_response()
}

#[derive(Deserialize)]
struct Done {
    #[serde(default)]
    done: bool,
}

async fn missions(
    State(desk): State<Arc<Desk>>,
    UrlPath(repo): UrlPath<String>,
    Query(Done { done }): Query<Done>,
) -> Response {
    blocking(move || {
        let route = format!("missions?done={done}");
        let mut page = desk.repo_route(&repo, &route, String::new, |r| read::missions(r, done))?;
        let dir = desk.served(&repo)?;
        for row in &mut page.missions {
            desk.settle(&repo, &dir, row);
        }
        // Kept once settled, so a stop still pending stays with the
        // unfinished missions.
        let finished =
            |row: &MissionRow| matches!(row.state, MissionState::Done | MissionState::Stopped);
        page.missions.retain(|row| finished(row) == done);
        page.fetched = desk.fetched(&repo, &dir);
        Ok(page)
    })
    .await
}

fn checked(id: &str) -> Result<(), Failure> {
    validate_id(id).map_err(Failure::BadRequest)
}

async fn mission(
    State(desk): State<Arc<Desk>>,
    UrlPath((repo, id)): UrlPath<(String, String)>,
) -> Response {
    blocking(move || {
        checked(&id)?;
        let (mut page, own) = desk.mission_read(&repo, &id)?;
        let dir = desk.served(&repo)?;
        let snapshot = desk.threads.snapshot();
        snapshot.join(&mut page.threads);
        page.t3 = snapshot.state;
        // A merged branch is deleted, and its pull request is still the
        // forge's, under the name the convention gives the branch.
        let agreed = page.mission.state != MissionState::Proposed;
        let branch = (page.mission.branch.clone()).or_else(|| agreed.then_some(own));
        page.pull_request = branch.and_then(|b| desk.pull_request(&repo, &dir, &b));
        desk.settle(&repo, &dir, &mut page.mission);
        page.can_stop &= desk.config.state.is_some();
        page.fetched = desk.fetched(&repo, &dir);
        Ok(page)
    })
    .await
}

/// `GET /api/repos/{repo}/missions/{id}/history`, kept while the commits it
/// was read from are unchanged, and given [`MISSION_HISTORY_LIMIT`].
async fn mission_history(
    State(desk): State<Arc<Desk>>,
    UrlPath((repo, id)): UrlPath<(String, String)>,
) -> Response {
    blocking(move || {
        checked(&id)?;
        let dir = desk.served(&repo)?;
        let deadline = Instant::now() + MISSION_HISTORY_LIMIT;
        // The walk stops itself at the deadline; the wait is bounded as
        // well, for a Git read that hangs before or within it.
        let read = move || {
            let missing = || format!("No mission {id} is on the base or on a branch.");
            let route = format!("mission-history {id}");
            let mut page = desk.repo_route(&repo, &route, missing, |r| {
                read::mission_history(r, &id, deadline)
            })?;
            page.fetched = desk.fetched(&repo, &dir);
            Ok(page)
        };
        bounded::within(MISSION_HISTORY_LIMIT, read)
            .map_err(|error| Failure::Failed(format!("{error:#}")))?
    })
    .await
}

async fn item(
    State(desk): State<Arc<Desk>>,
    UrlPath((repo, id)): UrlPath<(String, String)>,
) -> Response {
    blocking(move || {
        checked(&id)?;
        let missing = || format!("No item {id} is on the base or on a branch.");
        let (mut page, own) = desk.repo_route(&repo, &format!("item {id}"), missing, |r| {
            Ok(read::item(r, &id)?.map(|page| (page, r.branch_of(&id))))
        })?;
        let snapshot = desk.threads.snapshot();
        snapshot.join(&mut page.threads);
        page.t3 = snapshot.state;
        let dir = desk.served(&repo)?;
        page.fetched = desk.fetched(&repo, &dir);
        let ended = matches!(page.row.status, Status::Done | Status::Dropped);
        let branch =
            (page.row.branch.as_ref().map(|b| b.name.clone())).or_else(|| ended.then_some(own));
        page.pull_request = branch.and_then(|b| desk.pull_request(&repo, &dir, &b));
        Ok(page)
    })
    .await
}

#[derive(Deserialize)]
struct DocPath {
    path: String,
    at: Option<String>,
}

async fn doc(
    State(desk): State<Arc<Desk>>,
    UrlPath(repo): UrlPath<String>,
    Query(DocPath { path, at }): Query<DocPath>,
) -> Response {
    blocking(move || {
        let path = normalized(&path).ok_or_else(|| {
            Failure::BadRequest(format!(
                "`{path}` is not a Markdown file's path in the repository"
            ))
        })?;
        if let Some(at) = &at {
            let commit = at.len() == 40 && at.bytes().all(|b| b.is_ascii_hexdigit());
            if !commit {
                return Err(Failure::BadRequest(format!(
                    "`{at}` is not a commit's full ID"
                )));
            }
        }
        let missing = || format!("No file {path} is in that commit.");
        let route = format!("doc {path} {}", at.as_deref().unwrap_or("base"));
        desk.repo_route(&repo, &route, missing, |r| {
            read::doc(r, &path, at.as_deref())
        })
    })
    .await
}

/// `path`, from the repository's root, with `.` and `..` resolved; `None`
/// when it leaves the root or does not name a `.md` file.
fn normalized(path: &str) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            part => parts.push(part),
        }
    }
    let path = parts.join("/");
    path.ends_with(".md").then_some(path)
}

async fn inbox(State(desk): State<Arc<Desk>>) -> Response {
    blocking(move || {
        let snapshot = desk.threads.snapshot();
        let repos = desk.every(
            "inbox",
            read::inbox,
            |name, error| InboxRepo {
                repo: name.to_string(),
                error: Some(error),
                ..InboxRepo::default()
            },
            |name, dir, inbox| {
                for row in &mut inbox.proposed {
                    desk.settle(name, dir, row);
                }
                let live = snapshot.live(&desk.repo_holds(name, dir));
                let waiting = live
                    .into_iter()
                    .filter(|thread| thread.status == "waiting" && !thread.holds.is_empty());
                inbox.threads = waiting.collect();
                inbox.fetched = desk.fetched(name, dir);
            },
        );
        Ok(InboxResponse {
            repos,
            t3: snapshot.state,
            news: desk.news.recent(),
        })
    })
    .await
}

/// What is proposed in every repository, with each branch's pull request.
async fn proposed(State(desk): State<Arc<Desk>>) -> Response {
    blocking(move || {
        let repos = desk.every(
            "proposed",
            read::proposed,
            |name, error| ProposedRepo {
                repo: name.to_string(),
                error: Some(error),
                ..ProposedRepo::default()
            },
            |name, dir, proposed| {
                for plan in &mut proposed.plans {
                    // An amendment's pull request is its own branch's,
                    // which is not always the one its record is read from.
                    let on = plan.standing.as_ref().map(|s| s.branch.clone());
                    let branch = on.or_else(|| plan.mission.branch.clone());
                    plan.pull_request = branch.and_then(|b| desk.pull_request(name, dir, &b));
                    desk.settle(name, dir, &mut plan.mission);
                }
                for change in &mut proposed.changes {
                    change.pull_request = desk.pull_request(name, dir, &change.branch);
                }
                proposed.fetched = desk.fetched(name, dir);
            },
        );
        Ok(ProposedResponse { repos })
    })
    .await
}

/// Work in motion in every repository, with each thread T3 Code lists.
async fn motion(State(desk): State<Arc<Desk>>) -> Response {
    blocking(move || {
        let snapshot = desk.threads.snapshot();
        let repos = desk.every(
            "motion",
            read::motion,
            |name, error| MotionRepo {
                repo: name.to_string(),
                error: Some(error),
                ..MotionRepo::default()
            },
            |name, dir, motion| {
                let times = desk.branch_times(name, dir);
                for item in &mut motion.items {
                    let agents = item.holder.iter_mut().chain(item.reviewer.iter_mut());
                    agents.for_each(|agent| snapshot.join(std::slice::from_mut(agent)));
                    item.changed_at = item.branch.as_ref().and_then(|b| times.get(b)).cloned();
                }
                for mission in &mut motion.missions {
                    (mission.lead.iter_mut()).for_each(|a| snapshot.join(std::slice::from_mut(a)));
                    desk.settle(name, dir, &mut mission.mission);
                }
                motion.fetched = desk.fetched(name, dir);
            },
        );
        Ok(MotionResponse {
            repos,
            t3: snapshot.state,
        })
    })
    .await
}

/// What `atelier list --disputed` gives in every repository, with each
/// side's model where T3 Code knows the thread.
async fn disputed(State(desk): State<Arc<Desk>>) -> Response {
    blocking(move || {
        let snapshot = desk.threads.snapshot();
        let repos = desk.every(
            "disputed",
            read::disputed,
            |name, error| DisputedRepo {
                repo: name.to_string(),
                error: Some(error),
                ..DisputedRepo::default()
            },
            |name, dir, disputed| {
                disputed.fetched = desk.fetched(name, dir);
                let describe = |side: &mut crate::api::Side| desk.threads.describe(side);
                for rebuttal in &mut disputed.rebuttals {
                    rebuttal.implementer.iter_mut().for_each(describe);
                    rebuttal.raised_by.iter_mut().for_each(describe);
                    for judged in &mut rebuttal.judged {
                        judged.reviewer.iter_mut().for_each(describe);
                    }
                }
                for plan in &mut disputed.plans {
                    for review in &mut plan.reviews {
                        review.reviewer.iter_mut().for_each(describe);
                    }
                }
                for declined in &mut disputed.declined {
                    declined.raised_by.iter_mut().for_each(describe);
                    declined.planner.iter_mut().for_each(describe);
                }
            },
        );
        Ok(DisputedResponse {
            repos,
            t3: snapshot.state,
        })
    })
    .await
}

/// T3 Code's live threads as last polled, with what each holds in every
/// repository's records.
async fn threads(State(desk): State<Arc<Desk>>) -> Response {
    blocking(move || {
        let snapshot = desk.threads.snapshot();
        Ok(ThreadsResponse {
            threads: snapshot.live(&desk.holds()),
            t3: snapshot.state,
        })
    })
    .await
}

/// What the ID `id` names: the first record with it, item or mission, in
/// the repositories served, in the order the configuration gives them.
async fn record(State(desk): State<Arc<Desk>>, UrlPath(id): UrlPath<String>) -> Response {
    blocking(move || {
        checked(&id)?;
        let found = (desk.indexes().into_iter())
            .find_map(|index| index.records.into_iter().find(|r| r.id == id));
        found.ok_or_else(|| Failure::NotFound(format!("No repository served holds {id}.")))
    })
    .await
}

#[derive(Deserialize)]
struct ThreadQuery {
    thread: String,
}

/// Every record that names the identity `thread`, whether or not T3 Code
/// lists it as live.
async fn ties(
    State(desk): State<Arc<Desk>>,
    Query(ThreadQuery { thread }): Query<ThreadQuery>,
) -> Response {
    blocking(move || {
        if thread.is_empty() {
            return Err(Failure::BadRequest("`thread` names no identity.".into()));
        }
        let ties = (desk.indexes().into_iter())
            .flat_map(|index| index.ties)
            .filter(|(identity, _)| *identity == thread)
            .map(|(_, tie)| tie)
            .collect();
        Ok(TiesResponse { thread, ties })
    })
    .await
}

/// `POST /api/action`: the stop of a proposed plan.
async fn action(State(desk): State<Arc<Desk>>, Json(request): Json<ActionRequest>) -> Response {
    blocking(move || desk.action(request)).await
}

/// `POST /api/sessions`: a planning session for a mission, as a new T3
/// Code thread in the repository's T3 project.
async fn session(
    State(desk): State<Arc<Desk>>,
    Json(SessionRequest { repo, mission }): Json<SessionRequest>,
) -> Response {
    blocking(move || {
        checked(&mission)?;
        let (page, _) = desk.mission_read(&repo, &mission)?;
        let dir = desk.served(&repo)?;
        let t3 = desk.config.t3.as_ref();
        let title = &page.mission.title;
        Ok(sessions::start(
            t3,
            &desk.threads,
            &dir,
            &repo,
            &mission,
            title,
        ))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_route_kept_as_one_type_is_not_missing_to_a_reader_of_another() {
        let dir = tempfile::TempDir::new().unwrap();
        let root = dir.path();
        std::fs::create_dir(root.join(".atelier")).unwrap();
        std::fs::write(
            root.join(".atelier/config.toml"),
            "schema_version = 3\nslug = \"demo\"\nbase_branch = \"main\"\n",
        )
        .unwrap();
        let git = |args: &[&str]| atelier_core::git::run(root, args).unwrap();
        git(&["init", "-q", "-b", "main"]);
        git(&["add", "-A"]);
        let who = ["-c", "user.name=b", "-c", "user.email=b@b"];
        git(&[&who[..], &["commit", "-qm", "Configure"]].concat());

        let desk = Desk::new(toml::from_str("caller = \"ada\"\nroots = []\n").unwrap());
        for _ in 0..2 {
            let number = desk.read("demo", root, "route", |_| Ok(Some(7_u32)));
            assert_eq!(number.unwrap(), Some(7));
            let text = desk.read("demo", root, "route", |_| Ok(Some("seven".to_string())));
            assert_eq!(text.unwrap().as_deref(), Some("seven"));
        }
        assert_eq!(desk.built.load(Ordering::Relaxed), 2, "each is kept");
    }

    #[test]
    fn a_host_name_loses_its_port() {
        assert_eq!(host_name("localhost:3780"), "localhost");
        assert_eq!(host_name("desk.example.ts.net"), "desk.example.ts.net");
        assert_eq!(host_name("[::1]:3780"), "[::1]");
        assert_eq!(host_name("[::1]"), "[::1]");
    }

    #[test]
    fn an_origin_gives_its_host_name() {
        assert_eq!(origin_host("http://localhost:5173"), Some("localhost"));
        assert_eq!(
            origin_host("https://desk.example.ts.net"),
            Some("desk.example.ts.net")
        );
        assert_eq!(origin_host("http://[::1]:3780"), Some("[::1]"));
        assert_eq!(origin_host("null"), None);
        assert_eq!(origin_host("http://"), None);
    }

    #[test]
    fn a_document_path_stays_in_the_repository() {
        assert_eq!(normalized("docs/./a/../b.md").as_deref(), Some("docs/b.md"));
        assert_eq!(normalized("/docs//b.md").as_deref(), Some("docs/b.md"));
        assert_eq!(normalized("../b.md"), None);
        assert_eq!(normalized("docs/../../b.md"), None);
        assert_eq!(normalized("docs/b.txt"), None);
        assert_eq!(normalized(".md/.."), None);
    }
}
