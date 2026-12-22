import { isClaudeManagementTitle } from '../../../../../../shared/agent-status/title/agent-title-core'
import { containsAgentSpinnerGlyph } from '../../../../../../shared/agent-status/title/agent-title-glyphs'
import { getAgentLabel } from '../../../../../../shared/agent-status/title/agent-title-identity'
import { detectAgentStatusFromTitle } from '../../../../../../shared/agent-status/title/agent-title-status'
import { isSyntheticAgentPermissionTitle } from '../../../../../../shared/agent-status/title/synthetic-agent-title'

/** True when a title change alters agent activity classification (smart sort & attention inputs). */
export function isTitleClassificationChanged(previous: string, next: string): boolean {
  return (
    detectAgentStatusFromTitle(previous) !== detectAgentStatusFromTitle(next) ||
    isSyntheticAgentPermissionTitle(previous) !== isSyntheticAgentPermissionTitle(next)
  )
}

/** Captures every title-derived agent status/identity signal so display-only ticks stay keyed. */
export function titleSemanticSignature(title: string): string {
  const status = detectAgentStatusFromTitle(title) ?? ''
  const permission = isSyntheticAgentPermissionTitle(title) ? '1' : '0'
  const label = getAgentLabel(title) ?? ''
  const spinner = containsAgentSpinnerGlyph(title) ? '1' : '0'
  const mgmt = isClaudeManagementTitle(title) ? '1' : '0'
  return `${status}|${permission}|${label}|${spinner}|${mgmt}`
}
