export type RunStatus = 'pending' | 'started' | 'completed'

export interface Subject {
  id: string
  name: string
  agent: string | null
  tool: string | null
  notes: string | null
  created_at: string
}

export interface Run {
  id: string
  subject_id: string
  token: string
  task_code: string
  confirmation_code: string
  status: RunStatus
  created_at: string
  started_at: string | null
  completed_at: string | null
  /** the prompt this run was given and its template version; absent on older runs */
  prompt?: string | null
  prompt_template?: string | null
}

export interface RunEvent {
  id: number
  run_id: string
  kind: string
  data: Record<string, any>
  created_at: string
}

export interface SessionUser {
  id: string
  email: string
}
