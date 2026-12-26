/** Published program summaries at one commit. Only the listed fields cross the Desk boundary. */
export type ProgramsResponse = {
  repo: string
  commit: string
  enabled: boolean
  incomplete: boolean
  programs: Array<{
    id: string
    title: string
    status: "active" | "paused" | "concluded"
    direction: string | null
    currentFocus: string | null
    rationale: string | null
    outcome: string | null
    missions: Array<{ repo: string; id: string }>
    questions: Array<{ id: string; title: string; status: "open" | "answered" | "retired"; outcome: string | null }>
    experiments: Array<{ id: string; title: string; status: "planned" | "running" | "completed" | "abandoned"; questionId: string | null; hypothesis: string; outcome: string | null }>
    decisions: Array<{ id: string; title: string; status: "proposed" | "decided" | "superseded"; questionId: string | null; experimentIds: string[]; outcome: string | null; supersededBy: string | null }>
  }>
}
