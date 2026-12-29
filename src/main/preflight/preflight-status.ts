export type PreflightStatus = {
  git: { installed: boolean }
  gitea?: {
    configured: boolean
    authenticated: boolean
    account: string | null
    baseUrl: string | null
    baseUrlFromEnv?: boolean
    tokenConfigured: boolean
    unreachable?: boolean
    authFailure?: 'unauthorized' | 'forbidden'
  }
}
