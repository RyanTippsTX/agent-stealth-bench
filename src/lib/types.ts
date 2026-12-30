export type RunStatus = 'pending' | 'started' | 'completed'

export interface Run {
  id: string
  user_id: string
  /** per-user sequence number; the auto title is "Run #<number>" */
  number: number
  title: string
  notes: string | null
  token: string
  /** the phrase the visitor types, upper-case ("AMBER FALCON RIDGE 42") */
  task_code: string
  status: RunStatus
  /** the exact prompt this run was given and its template version */
  prompt: string
  prompt_template: string
  created_at: string
  started_at: string | null
  completed_at: string | null
  /** the run's place in the matrix, lowest at the top (null only for a run made before positions existed) */
  position: number | null
  /** set while archived (out of the matrix, in the archive list) */
  archived_at: string | null
}

export interface RunEvent {
  id: number
  run_id: string
  kind: string
  data: Record<string, any>
  created_at: string
}

/** Limits for user-editable run fields (the database enforces the same). */
export const TITLE_MAX = 120
export const NOTES_MAX = 20000
