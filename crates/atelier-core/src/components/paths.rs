//! Paths in a component's or a check's fields: globs from the repository's
//! root, and paths resolved within it.

use globset::{GlobBuilder, GlobSet, GlobSetBuilder};

/// A list of globs from the repository's root, each an inclusion or, with
/// `!` before it, an exclusion. `*` and `?` stay within one path segment;
/// `**` crosses them.
#[derive(Debug, Clone)]
pub struct Globs {
    include: GlobSet,
    exclude: GlobSet,
}

impl Globs {
    /// The globs `patterns` write, or why one is not a glob.
    pub fn new(patterns: &[String]) -> Result<Globs, String> {
        let (mut include, mut exclude) = (GlobSetBuilder::new(), GlobSetBuilder::new());
        for pattern in patterns {
            let (glob, set) = match pattern.strip_prefix('!') {
                Some(glob) => (glob, &mut exclude),
                None => (pattern.as_str(), &mut include),
            };
            if glob.is_empty() {
                return Err(format!("`{pattern}` is not a glob: it is empty"));
            }
            if glob.starts_with('/') || glob.split('/').any(|part| part == "..") {
                return Err(format!(
                    "`{pattern}` is not a glob from the repository's root: drop the leading `/` and any `..`"
                ));
            }
            // Git names files from the root, with no `./` before them and
            // no `/` after, so such a glob would select nothing, silently.
            if glob.starts_with("./") || glob.ends_with('/') {
                let mut wanted = glob.trim_start_matches("./").to_string();
                if wanted.ends_with('/') {
                    wanted += "**";
                }
                return Err(format!(
                    "`{pattern}` never matches: Git names a changed file from the repository's root, with no leading `./` and no trailing `/`; write `{}{wanted}`",
                    if pattern.starts_with('!') { "!" } else { "" }
                ));
            }
            let compiled = GlobBuilder::new(glob)
                .literal_separator(true)
                .build()
                .map_err(|error| format!("`{pattern}` is not a glob: {}", error.kind()))?;
            set.add(compiled);
        }
        let build = |set: GlobSetBuilder| set.build().map_err(|error| error.to_string());
        Ok(Globs {
            include: build(include)?,
            exclude: build(exclude)?,
        })
    }

    /// Whether `path` matches an inclusion.
    pub fn includes(&self, path: &str) -> bool {
        self.include.is_match(path)
    }

    /// Whether `path` matches an exclusion.
    pub fn excludes(&self, path: &str) -> bool {
        self.exclude.is_match(path)
    }

    /// Whether `path` matches an inclusion and no exclusion.
    pub fn matches(&self, path: &str) -> bool {
        self.includes(path) && !self.excludes(path)
    }
}

/// `path`, relative to the directory `dir` (both from the repository's
/// root, `""` the root itself), as a path from the root with no `.` or `..`
/// left: `""` for the root. Refused when it is empty, starts with `/`, or
/// leaves the repository.
pub fn resolve(dir: &str, path: &str) -> Result<String, String> {
    if path.is_empty() {
        return Err("the path is empty".into());
    }
    if path.starts_with('/') {
        return Err(format!(
            "`{path}` starts with `/`: give it relative to {}",
            match dir {
                "" => "the repository's root".to_string(),
                dir => format!("the component's directory, {dir}"),
            }
        ));
    }
    let mut parts: Vec<&str> = dir.split('/').filter(|part| !part.is_empty()).collect();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                if parts.pop().is_none() {
                    return Err(format!("`{path}` leaves the repository"));
                }
            }
            part => parts.push(part),
        }
    }
    Ok(parts.join("/"))
}
