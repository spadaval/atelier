// Generate a disposable T3 checkout. Only the source patches and Atelier modules live in Git.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file) => readFileSync(join(root, file), "utf8");
const pin = JSON.parse(read("upstream.lock"));
if (!/^[0-9a-f]{40}$/.test(pin.commit)) throw new Error("Invalid T3 commit in upstream.lock");
const mode = process.argv[2] ?? "build";
if (!["prepare", "build", "test", "dev"].includes(mode))
  throw new Error("Expected prepare, build, test or dev");
if (process.env.VITE_HTTP_URL || process.env.VITE_WS_URL)
  throw new Error("Unset VITE_HTTP_URL and VITE_WS_URL so the desktop bridge selects the backend.");
const cache = join(root, ".cache");
const source = join(cache, pin.commit);
const archive = source + ".tar.gz";
const web = join(source, "apps/web");
const overlay = join(web, "src/atelier");
const run = (cmd, args, cwd = source) =>
  execFileSync(cmd, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, GIT_CEILING_DIRECTORIES: cache },
    shell: process.platform === "win32" && cmd === "pnpm",
  });

mkdirSync(cache, { recursive: true });
if (!existsSync(archive)) {
  const url = "https://codeload.github.com/pingdotgg/t3code/tar.gz/" + pin.commit;
  run("curl", ["-fLsS", "--proto", "=https", "--retry", "2", "-o", archive + ".part", url], cache);
  renameSync(archive + ".part", archive);
}
const actual = createHash("sha256").update(readFileSync(archive)).digest("hex");
if (actual !== pin.sha256) {
  throw new Error(
    `T3 archive ${archive} SHA-256 ${actual}, expected ${pin.sha256}. Verify the upstream pin and remove the damaged archive.`,
  );
}
// Restore tracked inputs before applying patches again. Preserve the dependency cache.
mkdirSync(source, { recursive: true });
rmSync(overlay, { recursive: true, force: true });
run("tar", ["-xzf", archive, "--strip-components=1", "--exclude=*/.repos/*"]);
const patches = readdirSync(join(root, "patches"))
  .filter((p) => p.endsWith(".patch"))
  .sort()
  .map((p) => join(root, "patches", p));
if (!patches.length) throw new Error("Missing Atelier source patches");
run("git", ["apply", "--check", ...patches]);
run("git", ["apply", ...patches]);
if (
  !readFileSync(join(web, "src/components/AppSidebarLayout.tsx"), "utf8").includes(
    "AtelierProvider",
  )
)
  throw new Error("T3 source patches did not install AtelierProvider in " + web);

cpSync(join(root, "src"), overlay, { recursive: true });
cpSync(join(root, "integration"), join(overlay, "integration"), { recursive: true });
cpSync(join(root, "../desk/src/api"), join(overlay, "desk-api"), { recursive: true });
writeFileSync(
  join(overlay, "build.ts"),
  "export const desktopVersion = " + JSON.stringify(pin.desktop) + ";\n",
);
// Reuse the existing pages and pure models while the old extension remains available.
for (const group of ["home", "mission", "thread"]) {
  const dir = "../t3-extension/src/" + group;
  mkdirSync(join(overlay, group), { recursive: true });
  for (const name of readdirSync(join(root, dir))) {
    if (name !== "model.ts" && (!name.endsWith(".tsx") || name === "mount.tsx")) continue;
    const code = read(join(dir, name))
      .replaceAll("../../../desk/src/api/", "~/atelier/desk-api/")
      .replaceAll("../t3/ui/", "~/components/ui/")
      .replaceAll("../host/api", "../api");
    writeFileSync(join(overlay, group, name), code);
  }
}
for (const name of readdirSync(join(web, "public"))) {
  if (/^(apple-touch-icon|favicon|icon-\d+x\d+|manifest\.webmanifest)/.test(name))
    rmSync(join(web, "public", name));
}
cpSync(join(root, "atelier.svg"), join(web, "public/atelier.svg"));
run("pnpm", [
  "--filter",
  "@t3tools/web...",
  "--filter",
  "@t3tools/monorepo",
  "install",
  "--frozen-lockfile",
  "--ignore-scripts",
]);
if (mode === "dev") run("pnpm", ["run", "dev:web"]);
if (mode === "test") {
  run(process.execPath, [
    join(root, "../ts/node_modules/typescript/bin/tsc"),
    "--noEmit",
    "-p",
    "apps/web/tsconfig.json",
  ]);
  const tests = globSync("src/atelier/**/*.test.{ts,tsx}", { cwd: web });
  for (const browser of [false, true]) {
    const files = tests.filter((name) => name.includes(".browser.test.") === browser);
    if (!files.length)
      throw new Error("No " + (browser ? "browser" : "unit") + " tests in " + overlay);
    run("pnpm", ["exec", "vp", "test", "run", ...files], web);
  }
}
if (mode === "build") {
  run("pnpm", ["run", "build"], web);
  const html = readFileSync(join(web, "dist/index.html"), "utf8");
  if (!html.includes("/atelier.svg") || !html.includes("<title>Atelier"))
    throw new Error("Expected Atelier branding in " + join(web, "dist/index.html"));
  for (const [, path] of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
    if (!existsSync(join(web, "dist", path))) throw new Error("Missing web build asset " + path);
  }
  const dist = join(root, "dist");
  rmSync(dist, { recursive: true, force: true });
  cpSync(join(web, "dist"), dist, { recursive: true });
  cpSync(join(source, "LICENSE"), join(dist, "LICENSE-T3"));
  cpSync(join(root, "upstream.lock"), join(dist, "upstream.json"));
  console.log("Atelier frontend for Nightly " + pin.desktop + " built in " + dist);
}
