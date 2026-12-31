import { redactKagiSessionToken } from '../../../../shared/browser/navigation/browser-url'
import { isRecord } from '../../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import type { BrowserLoadError } from '../../../../shared/browser/workspaces/browser-workspace-types'
import { errorMessage } from '../../../../shared/errors/error-message'

export function navigationFailureText(
  navigationUrl: string,
  error: unknown,
  reported: BrowserLoadError | null
): string {
  const failedUrl = isRecord(error) && typeof error.url === 'string' ? error.url : ''
  if ([navigationUrl, failedUrl].some((url) => redactKagiSessionToken(url) !== url)) {
    return 'Private navigation failed.'
  }
  // Orca's own refusal (code 0) says what to do about it; Chromium's error is a bare code.
  return reported?.code === 0 ? reported.description : errorMessage(error)
}
