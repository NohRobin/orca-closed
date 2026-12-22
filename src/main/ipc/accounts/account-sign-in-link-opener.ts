import { shell } from 'electron'
import { isClaudeLocalSignInLink } from '../../claude-accounts/sign-in/claude-sign-in-browser'

export type AccountSignInProvider = 'claude'

/** Allow only the provider's own HTTPS sign-in page. */
export function isOpenableAccountSignInLink(signInLink: string): boolean {
  let url: URL
  try {
    url = new URL(signInLink)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    return false
  }
  return isClaudeLocalSignInLink(signInLink)
}

export function openAccountSignInLink(provider: AccountSignInProvider, signInLink: string): void {
  if (!isOpenableAccountSignInLink(signInLink)) {
    // Log only the host: query parameters carry OAuth state.
    console.warn(
      `[${provider}-accounts] Refused to open a sign-in link on host ${linkHost(signInLink)}.`
    )
    return
  }
  void shell.openExternal(new URL(signInLink).toString()).catch((error: unknown) => {
    console.warn(`[${provider}-accounts] Could not open the sign-in link:`, error)
  })
}

function linkHost(signInLink: string): string {
  try {
    return new URL(signInLink).host || '(none)'
  } catch {
    return '(unparseable)'
  }
}
