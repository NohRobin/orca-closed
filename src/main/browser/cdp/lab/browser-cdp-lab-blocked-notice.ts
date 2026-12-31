import type { WebContents } from 'electron'
import type { BrowserCdpLabBlockedEvent } from '../../../../shared/browser/runtime/browser-cdp-lab'
import { blockedBrowserCdpLabAddresses } from './browser-cdp-lab-session-policy'

export const BROWSER_CDP_LAB_REFUSAL =
  '실험실 직접 연결은 이 컴퓨터(localhost, 127.0.0.1)와 사람이 허용한 주소에서만 됩니다.'

/** For the agent, which cannot add an address itself. */
export function browserCdpLabBlockedNotice(blocked: string[]): string {
  return `실험실이 막은 주소: ${blocked.join(', ')}. 필요한 주소면 사용자에게 설정 › 일반 › 실험적에서 추가해 달라고 하세요. 에이전트는 추가할 수 없습니다.`
}

export function browserCdpLabPageBlockedText(address: string | null): string {
  return `${BROWSER_CDP_LAB_REFUSAL} ${address ?? '이 주소'}: 열려면 사람이 설정 › 일반 › 실험적에서 추가한 뒤 다시 시도하세요.`
}

/** Tells the person on the tab itself. Pages can be refused before their tab is known. */
export function sendBrowserCdpLabBlocked(
  guest: WebContents,
  context: { browserPageId: string; renderer: WebContents } | null
): void {
  const blocked = context ? blockedBrowserCdpLabAddresses(guest.session, guest.id) : []
  if (context && blocked.length > 0) {
    context.renderer.send('browser:cdpLabBlocked', {
      browserPageId: context.browserPageId,
      blocked
    } satisfies BrowserCdpLabBlockedEvent)
  }
}
