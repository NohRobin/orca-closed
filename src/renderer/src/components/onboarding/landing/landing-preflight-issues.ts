import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export type PreflightIssue = {
  id: string
  title: string
  description: string
}

export type LandingPreflightStatus = {
  git: { installed: boolean }
}

export function getLandingPreflightIssues(
  status: LandingPreflightStatus,
  t: Translate = translate
): PreflightIssue[] {
  const issues: PreflightIssue[] = []

  if (!status.git.installed) {
    issues.push({
      id: 'git',
      title: t('auto.components.Landing.e5b7296d9d', 'Git is not installed'),
      description: t(
        'auto.components.Landing.b673e7cf1b',
        'Git is required for Git projects, source control, and workspace management.'
      )
    })
  }

  return issues
}
