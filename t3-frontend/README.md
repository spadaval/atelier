# Atelier desktop frontend

An unofficial frontend based on the T3 Code source. It is independent of T3 Tools, Inc. T3 Code supplies the desktop bridge, accounts, connected environments and agents. Desk owns Atelier records and actions.

This replaces the entire web frontend on one device. It occupies the same slot as Classic. Only use builds you trust. A frontend can read conversations and run commands with your permissions.

## Build from a checkout

Use Node 26.14.0, pnpm 12 (the upstream workspace selects 12.26.0), Git, curl and tar. From this directory run the following commands. The web dependencies and pinned source are cached locally under `.cache/`. The first build downloads a large source archive.

```sh
node scripts/build.mjs build
node scripts/install.mjs
```

Match **About T3 Code** to [upstream.lock](upstream.lock). The second command copies the build into a new folder under `~/.local/share/atelier-frontend` and prints its path. You can pass another parent directory as its argument. Desktop watches the chosen folder, so select a copy that future builds will leave untouched. Save unsent work, stop any old T3 Custom injector, and relaunch the official desktop normally. In **View → Use Custom Frontend…** choose the absolute path to the build folder, then **Trust and Use**. To recover even from a blank screen use **View → Restore Bundled Frontend**. To return to Classic select its folder again.

## Connect a Desk

Use a Desk built from this checkout. Grant each trusted desktop origin both read and embedded-page access in its top-level TOML configuration and restart the service.

```toml
read_origins = ["t3code://app"]
embed_origins = ["t3code://app"]
```

Open Atelier in the sidebar or Settings → General. Supply the Desk origins reachable from the desktop, one per line. The read policy is opt-in. All frontends selected under the same origin have the same access. Use trusted Desks on a private network or HTTPS. Desk keeps its normal Host and action checks. Browser access policy is not authentication.

**Import existing settings** accepts the old extension's `config.json`. Review the origins and save. This copies repository aliases, project links, a pin and the conversation link preference when present. Launcher settings and updater commands are ignored. The frontend stores preferences in this desktop profile's local storage. Remove all Desk origins and save to stop requests.

## Use Atelier

- Open **Atelier** below sidebar search. The count includes items needing a human, threads awaiting attention and proposed missions across configured Desks. The overview shows the last check and individual failures. It refreshes while visible and on focus. Use the refresh button to retry.
- Select a repository for its project home and missions, or **This thread** for work tied to the conversation. Inbox and record views embed the Desk so actions run through its own interface. Back returns to the previous view. Escape closes Atelier. The sheet leaves T3's own panel selection alone.
- Projects follow a unique repository identity. For duplicate matches, choose an explicit project link in Atelier settings. You can also leave a project unlinked or pin a repository for browsing. Suggestions always use the draft's project link. They can fill the composer, ask before replacing text and never send it.
- Hover a recognized record ID for details or click it to open the record. Desks are searched in configured order. Only a definite missing record (HTTP 404) advances to the next Desk. Existing links and code blocks keep their normal behavior.

## Develop and update

Use Bun from [the CLI pin](../ts/.bun-version) to install its type checker. From this directory, run these commands in order. CI installs the matching headless browser with its system dependencies.

```sh
(cd ../ts && bun install --frozen-lockfile)
node scripts/build.mjs prepare
node .cache/*/apps/web/node_modules/playwright/cli.js install --only-shell chromium
node scripts/build.mjs test
node scripts/build.mjs build
```

The prepare step verifies the source archive, restores upstream files, checks and applies the patches, copies the local modules and installs frozen dependencies. The overlay reuses Desk API types and the extension's React pages with T3's own UI components and new read hooks. No injector, DOM probes or debugging port are needed. For a web development server use `node scripts/build.mjs dev`. Edit files here and rerun to restage changes. Keep `VITE_HTTP_URL` and `VITE_WS_URL` unset.

For an upgrade, find the exact matching [upstream release tag](https://github.com/pingdotgg/t3code/tags), verify its commit, download `https://codeload.github.com/pingdotgg/t3code/tar.gz/<commit>` and record the archive's SHA-256 and version in `upstream.lock`. Review desktop origin handling, bridge methods and changes to each patched component. Resolve conflicts in `patches/`, run the checks above, install a fresh copy and select it manually. Return to a previous folder through the same menu if necessary. There is no background updater for Atelier.

Before distributing a build, exercise desktop sign-in, environment switching, a real Desk action, reload and bundled recovery in a separate test profile. The browser suite uses fixtures. Keep the upstream license with the build.
