export const MODEL_CONNECTION_AGENTS = ['claude', 'opencode'] as const
export type ModelConnectionAgent = (typeof MODEL_CONNECTION_AGENTS)[number]

export const MODEL_CONNECTION_STEPS = ['address', 'answer', 'tool'] as const
export type ModelConnectionStep = (typeof MODEL_CONNECTION_STEPS)[number]

export type ModelConnectionProblem =
  | 'cliMissing'
  | 'cliFailed'
  | 'addressMissing'
  | 'addressBlocked'
  | 'connectionFailed'
  | 'authFailed'
  | 'modelName'
  | 'serverError'
  | 'answerNotKorean'
  | 'toolFormat'
  | 'timedOut'
  | 'unknown'

/** Codes only: server text and keys never leave the main process. */
export type ModelConnectionResult =
  | { status: 'passed' }
  | { status: 'failed'; step: ModelConnectionStep; problem: ModelConnectionProblem }
  | { status: 'canceled' }

export type ModelConnectionProgress = { requestId: string; step: ModelConnectionStep }

/** Each CLI run may load a cold model, so it gets longer than a commit message does by default. */
export const MODEL_CONNECTION_STEP_TIMEOUT_MS = 120_000
