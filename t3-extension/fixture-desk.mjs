// A Desk serving a repository the extension's tests own: its records are written here, with fixed
// IDs, titles and statuses, so no expectation depends on a live repository.
//
// As a module, `startFixtureDesk()` builds the repository in a temporary directory, starts
// `atelier-desk` on a free port and returns its URL. Run directly, it does the same and serves until
// interrupted, printing the URL to give the tests as DESK:
//
//   node fixture-desk.mjs            # then, elsewhere: DESK=<printed URL> node test-extension.mjs
//
// The Desk is `ATELIER_DESK`, else `ts/dist/atelier-desk` of this checkout, the Bun Desk service;
// its app is `DESK_APP`, else `desk/dist`. Build them with `bun install && bun run build` in `ts/`
// and `pnpm --dir desk build`.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const checkout = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The repository is served as `atelier`, the name the extension uses as its reference prefix, and
// its origin gives the identity T3's fixture project carries. The origin is never fetched: the Desk
// fetches nothing with `fetch_seconds = 0`, and the repository names no forge.
export const fixture = {
  repo: 'atelier',
  identity: 'example.invalid/fixture/atelier',
  origin: 'https://example.invalid/fixture/atelier.git',
  // Open, with one item started and threads T3 lists: GET /api/sidebar lists it first.
  mission: { id: 'atelier-fm01', title: 'Fixture mission' },
  // Open, with one needs-human item and no threads: the sidebar's "1 more mission".
  quietMission: { id: 'atelier-fm03', title: 'Quiet mission' },
  // Done: resolved by GET /api/records but not in the sidebar. It has a Result, and its two items
  // were merged after one review round and after two, so its page has lanes and merged items.
  closedMission: { id: 'atelier-fm02', title: 'Closed fixture mission' },
  closedItems: {
    once: { id: 'atelier-fd01', title: 'Reviewed once' },
    twice: { id: 'atelier-fd02', title: 'Reviewed twice' },
  },
  items: {
    started: { id: 'atelier-fi01', title: 'First item' },
    waiting: { id: 'atelier-fi02', title: 'Second item' },
    done: { id: 'atelier-fi03', title: 'Third item' },
    quiet: { id: 'atelier-fi04', title: 'Quiet item' },
    // In no mission; the test's conversations name it.
    reference: { id: 'atelier-rf01', title: 'Fixture reference item' },
  },
  // Thread identities, as T3's fixture names its threads.
  threads: { lead: 'thread-b', reviewer: 'remote-thread-0123456789', implementer: 'thread-a' },
};

const created = '2026-11-01T09:00:00Z';
// Thread identities are written as quoted strings: T3 names a thread started over MCP `mcp:<uuid>`.

function mission({ id, title }, status, lead, result) {
  return `---\nschema: atelier.mission\nschema_version: 3\nid: ${id}\ntitle: ${title}\nstatus: ${status}\nlabels: []\nlead: ${lead ? JSON.stringify(lead) : 'null'}\nplanners: []\ncreated_at: ${created}\n---\n\n## Why\n\nThe extension's tests need one.\n\n## Outcome\n\nThey pass.\n${result ? `\n## Result\n\n${result}\n` : ''}`;
}

// The closed mission's steps, as the commit subjects Atelier writes and at fixed times, oldest first:
// the Desk reads a mission's history from them (`GET /api/history`), and the done page draws its
// lanes and counts review rounds from that history.
const closedSteps = ({ closedMission: m, closedItems: { once, twice } }) => [
  ['2026-11-02T09:00:00Z', `Merge ${m.id}`],
  ['2026-11-02T09:30:00Z', `Start ${once.id}`],
  ['2026-11-02T10:00:00Z', `Start ${twice.id}`],
  ['2026-11-02T12:00:00Z', `Submit ${once.id}`],
  ['2026-11-02T13:00:00Z', `Review ${once.id}, round 1: approved`],
  ['2026-11-02T13:30:00Z', `Merge ${once.id}`],
  ['2026-11-02T14:00:00Z', `Submit ${twice.id}`],
  ['2026-11-02T15:00:00Z', `Review ${twice.id}, round 1: changes requested`],
  ['2026-11-02T17:00:00Z', `Submit ${twice.id}`],
  ['2026-11-02T18:00:00Z', `Review ${twice.id}, round 2: approved`],
  ['2026-11-02T18:30:00Z', `Merge ${twice.id}`],
  ['2026-11-02T19:00:00Z', `Close ${m.id}`],
];

function item({ id, title }, { status, mission = 'null', labels = '[]', implementers = '[]' }) {
  return `---\nschema: atelier.item\nschema_version: 3\nid: ${id}\ntitle: ${title}\nstatus: ${status}\nmission: ${mission}\nlabels: ${labels}\npriority: medium\nblocked_by: []\nimplementers: ${implementers}\nready: null\ntrivial: null\ncaused_by: null\ncreated_at: ${created}\n---\n\n## Goal\n\nBe ${title.toLowerCase()}.\n\n## Ready for review\n\n- [ ] It is there.\n`;
}

function review(reviewer) {
  return `---\nschema: atelier.review\nschema_version: 3\nround: 1\ncommit: 0000000000000000000000000000000000000000\nreviewers:\n- ${JSON.stringify(reviewer)}\nmodel: fixture\nverdict: approve\ncreated_at: ${created}\n---\n\n## Summary\n\nThe fixture plan.\n`;
}

async function write(root, file, text) {
  await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await fs.writeFile(path.join(root, file), text);
}

// The repository at `root`: on master, the mission open with its three items (one open, one open
// and needs-human, one done), the quiet mission open with one needs-human item, the closed mission
// with its two done items and their steps, and the reference item; on branch atelier-fi01, its item
// building, held by the implementer.
// `threads` names the lead and the implementer; the test instance passes its own thread for both.
export async function writeFixtureRepository(root, threads = fixture.threads) {
  const { mission: open, quietMission, closedMission, closedItems, items } = fixture;
  const git = (...args) => execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...args], { cwd: root, stdio: 'pipe' });
  const dated = (at, ...args) => execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', ...args], { cwd: root, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
  await fs.mkdir(root, { recursive: true });
  git('init', '-q', '-b', 'master');
  git('remote', 'add', 'origin', fixture.origin);
  await write(root, '.atelier/config.toml', 'schema_version = 3\nslug = "atelier"\nbase_branch = "master"\n');
  await write(root, `.atelier/missions/${open.id}/mission.md`, mission(open, 'open', threads.lead));
  await write(root, `.atelier/missions/${open.id}/reviews/1-fx01.md`, review(threads.reviewer));
  await write(root, `.atelier/missions/${quietMission.id}/mission.md`, mission(quietMission, 'open'));
  await write(root, `.atelier/missions/${closedMission.id}/mission.md`, mission(closedMission, 'done', null, 'Both items merged. The second needed a second review round for a missing check.'));
  for (const done of Object.values(closedItems)) await write(root, `.atelier/items/${done.id}/item.md`, item(done, { status: 'done', mission: closedMission.id }));
  await write(root, `.atelier/items/${items.started.id}/item.md`, item(items.started, { status: 'open', mission: open.id }));
  await write(root, `.atelier/items/${items.waiting.id}/item.md`, item(items.waiting, { status: 'open', mission: open.id, labels: '[needs-human]' }));
  await write(root, `.atelier/items/${items.done.id}/item.md`, item(items.done, { status: 'done', mission: open.id }));
  await write(root, `.atelier/items/${items.quiet.id}/item.md`, item(items.quiet, { status: 'open', mission: quietMission.id, labels: '[needs-human]' }));
  await write(root, `.atelier/items/${items.reference.id}/item.md`, item(items.reference, { status: 'open' }));
  git('add', '-A');
  dated(created, 'commit', '-qm', 'Fixture records');
  for (const [at, subject] of closedSteps(fixture)) dated(at, 'commit', '-q', '--allow-empty', '-m', subject);
  git('switch', '-qc', items.started.id);
  await write(root, `.atelier/items/${items.started.id}/item.md`, item(items.started, { status: 'building', mission: open.id, implementers: `[${JSON.stringify(threads.implementer)}]` }));
  git('commit', '-qam', `Start ${items.started.id}`);
  git('switch', '-q', 'master');
}

// The address in atelier-desk's "serving on <url>" line, once the whole line has arrived, or null.
export function servingUrl(text) {
  return text.match(/serving on (http:\/\/\S+)\r?\n/)?.[1] ?? null;
}

// The Desk's binary and app, or an error naming the one that is missing and how to build it.
export async function deskBuild() {
  const binary = process.env.ATELIER_DESK ?? path.join(checkout, 'ts', 'dist', process.platform === 'win32' ? 'atelier-desk.exe' : 'atelier-desk');
  const app = process.env.DESK_APP ?? path.join(checkout, 'desk', 'dist');
  for (const [what, file, how] of [['atelier-desk', binary, 'bun install && bun run build in ts/, or set ATELIER_DESK'], ["the Desk's app", path.join(app, 'index.html'), 'pnpm --dir desk install && pnpm --dir desk build, or set DESK_APP']]) {
    await fs.access(file).catch(() => { throw new Error(`No ${what} at ${file}: run ${how}.`); });
  }
  return { binary, app };
}

// Writes the fixture repository and a Desk configuration serving it on a free loopback port under
// `dir`, and returns the command that serves it: run `binary` with `args`, and read the address from
// its "serving on" line (`servingUrl`). `embedOrigins` are the pages that may frame it, and `t3`, as
// `{ command, url }`, the T3 Code whose threads it reads; without one it reads no threads.
export async function writeFixtureDesk(dir, { threads = fixture.threads, embedOrigins = [], t3 = null } = {}) {
  const { binary, app } = await deskBuild();
  await writeFixtureRepository(path.join(dir, 'repos', fixture.repo), threads);
  const config = path.join(dir, 'desk.toml');
  const toml = value => JSON.stringify(value);
  const lines = [`caller = "fixture"`, `roots = [${toml(path.join(dir, 'repos'))}]`, `state = ${toml(path.join(dir, 'state'))}`, `app = ${toml(app)}`, 'fetch_seconds = 0', `listen = ["127.0.0.1:0"]`, `embed_origins = ${toml(embedOrigins)}`];
  if (t3) lines.push('', '[t3]', `command = ${toml(t3.command)}`, `url = ${toml(t3.url)}`);
  await fs.writeFile(config, [...lines, ''].join('\n'));
  return { binary, args: ['--config', config] };
}

// Builds the fixture repository under a new temporary directory and serves it with atelier-desk on
// a free loopback port. `stop()` ends the Desk and removes the directory; `log()` is its output.
export async function startFixtureDesk() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'atelier-fixture-desk-'));
  const { binary, args } = await writeFixtureDesk(temp).catch(async error => { await fs.rm(temp, { recursive: true, force: true }); throw error; });
  const desk = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const url = await new Promise((resolve, reject) => {
    // Each stream on its own: a chunk can end mid-line, and the two streams' chunks interleave.
    const listen = stream => {
      let text = '';
      stream.on('data', chunk => {
        output += chunk; text += chunk;
        const serving = servingUrl(text);
        if (serving) resolve(serving);
      });
    };
    listen(desk.stdout); listen(desk.stderr);
    desk.on('error', reject);
    desk.on('exit', code => reject(new Error(`atelier-desk exited with ${code} before serving:\n${output}`)));
  });
  return {
    url,
    log: () => output,
    async stop() {
      if (desk.exitCode === null) { desk.kill(); await new Promise(resolve => desk.once('exit', resolve)); }
      await fs.rm(temp, { recursive: true, force: true });
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const desk = await startFixtureDesk();
  console.log(`The fixture Desk serves ${fixture.repo} at ${desk.url}. Interrupt to stop it.`);
  const stop = async () => { await desk.stop(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
