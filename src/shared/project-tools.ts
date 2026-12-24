export const qualityChecks = [
  'type-check',
  'lint',
  'format',
  'i18n:check',
  'jex:audit',
  'test:affected'
]
export type ProjectCommand = {
  name: string
  script: string
  group: string
  body: string
  server?: 'vite' | 'storybook'
  prettierTargets?: string[]
  blocked?: string
}
export type ProjectRun = {
  status: 'running' | 'passed' | 'failed' | 'cancelled'
  log: string
  port?: number
  ready?: boolean
}
export type ProjectSnapshot = {
  root: string
  revision: string
  trusted: boolean
  commands: ProjectCommand[]
  runs: Record<string, ProjectRun>
}
export type ProjectRequest = { worktreeId: string } & (
  | { action: 'inspect' | 'status' }
  | { action: 'stop'; names: string[] }
  | { action: 'run'; names: string[]; revision: string; approve: boolean }
)
