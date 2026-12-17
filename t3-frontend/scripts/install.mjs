// Keep each trusted folder immutable. Desktop watches it for changes.
import { cpSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = join(root, "dist");
const lock = readFileSync(join(root, "upstream.lock"), "utf8");
if (
  readFileSync(join(dist, "upstream.json"), "utf8") !== lock ||
  !readFileSync(join(dist, "index.html"), "utf8").includes("/atelier.svg")
) {
  throw new Error("Rebuild the Atelier frontend from this checkout before installing " + dist);
}
const base = process.argv[2] ?? join(homedir(), ".local", "share", "atelier-frontend");
mkdirSync(base, { recursive: true });
const destination = mkdtempSync(join(base, JSON.parse(lock).desktop + "-"));
cpSync(dist, destination, { recursive: true });
console.log("Select this folder in View → Use Custom Frontend…\n" + destination);
