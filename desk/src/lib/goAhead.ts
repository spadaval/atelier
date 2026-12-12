// Types for the human's go-ahead on a proposed plan, which only the
// TypeScript Desk service gives and takes (atelier-c63p). They are written
// here by hand, not generated into src/api/, because the Rust service has no
// such action: a page read from it has no `authorization`, and the app then
// offers no go-ahead.
import type { MissionPage } from "../api/MissionPage";

/** `POST /api/action` with `action: "authorize"`: the human's go-ahead for the plan at `commit`, the commit the page showed them. */
export type AuthorizeAction = { repo: string; id: string; commit: string; direction: string };

/** A requirement a plan still owes before it can merge, and who resolves it. */
export type Owed = { message: string; resolver: string; decision: boolean };

/** A proposed plan's go-ahead as the TypeScript service reads it from `authorizePlan`. */
export type Authorization = {
  /** Whether the Desk can record a go-ahead from the page. */
  can_record: boolean;
  /** The plan commit the page shows, which a go-ahead from it covers. */
  commit: string;
  /** Where the go-ahead stands: covered, missing, stale, unchecked, not needed or earlier rule. */
  go_ahead: string;
  /** The go-ahead that covers the plan as it stands, if one does. */
  covering: { from: string; commit: string; at: string; direction: string } | null;
  /** Each requirement still outstanding before the plan can merge. */
  owed: Owed[];
};

/** A mission page as the TypeScript service gives it: with `authorization` for a proposed plan. */
export type MissionPageNext = MissionPage & { authorization?: Authorization | null };
