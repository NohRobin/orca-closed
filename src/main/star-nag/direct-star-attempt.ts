import { type StarNagPromptSession, trackStarNagSessionOutcome } from './prompt-session-telemetry'

export async function runStarNagDirectStarAttempt(session: StarNagPromptSession): Promise<boolean> {
  trackStarNagSessionOutcome(session, 'star_clicked', { mode: 'web' })
  session.mode = 'web'
  return false
}
