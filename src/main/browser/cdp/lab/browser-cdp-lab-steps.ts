import { setTimeout as delay } from 'node:timers/promises'
import { webContents, type WebContents } from 'electron'
import type {
  BrowserCdpLabPageAction,
  BrowserCdpLabSteps
} from '../../../../shared/rpc-contract/browser/browser-cdp-lab-params'
import { openedBrowserCdpLabDialog } from './browser-cdp-lab-dialogs'
import { BrowserCdpLabActionError } from './browser-cdp-lab-helper'
import { browserManager } from '../../guest-lifecycle/manager/browser-manager'

// With one last action, load and read, this ends before the CLI stops waiting at 60 s.
const START_WITHIN_MS = 30_000
const LOAD_TIMEOUT_MS = 5_000

type Deliver = (action: BrowserCdpLabPageAction) => Promise<Record<string, unknown>>

function actionOf(
  page: string,
  step: BrowserCdpLabSteps['steps'][number]
): BrowserCdpLabPageAction {
  switch (step.op) {
    case 'click':
      return { page, action: 'click', element: step.element }
    case 'fill':
      return { page, action: 'fill', element: step.element, value: step.value }
    case 'press':
      return { page, action: 'press', key: step.key }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function loaded(guest: WebContents): Promise<void> {
  const deadline = Date.now() + LOAD_TIMEOUT_MS
  while (!guest.isDestroyed() && guest.isLoadingMainFrame() && Date.now() < deadline) {
    await delay(20)
  }
}

function reportOf(step: BrowserCdpLabSteps['steps'][number], index: number) {
  // Never the typed value or key: this ends up in the chat's record.
  return { step: index + 1, op: step.op, ...('element' in step ? { element: step.element } : {}) }
}

/** Each step passes the same checks as an action sent alone; the reply ends with the new screen. */
export async function runBrowserCdpLabSteps(
  { page, steps }: BrowserCdpLabSteps,
  deliver: Deliver
): Promise<Record<string, unknown>> {
  const guestId = browserManager.getGuestWebContentsId(page)
  const guest = guestId === null ? undefined : webContents.fromId(guestId)
  const started = Date.now()
  let moved = guest?.isWaitingForResponse() === true
  const watch = (details: { isMainFrame: boolean }): void => {
    moved ||= details.isMainFrame
  }
  guest?.on('did-start-navigation', watch)
  let done = 0
  let stopped: string | undefined
  let failure: unknown
  try {
    for (const step of steps) {
      // A ref from the screen the agent read could name another control on the next one.
      if (moved) {
        stopped = '화면이 다른 주소로 이동하기 시작해 멈췄습니다.'
        break
      }
      if (Date.now() - started > START_WITHIN_MS) {
        stopped = '시간이 오래 걸려 멈췄습니다.'
        break
      }
      const opened = guest ? await openedBrowserCdpLabDialog(guest) : false
      if (opened !== false) {
        stopped = opened
          ? '읽은 화면에 없던 대화상자가 열려 멈췄습니다.'
          : '화면이 응답하지 않아 멈췄습니다.'
        break
      }
      await deliver(actionOf(page, step))
      done++
    }
  } catch (error) {
    failure = error
    stopped = messageOf(error)
  } finally {
    guest?.off('did-start-navigation', watch)
  }
  if (guest && moved) {
    await loaded(guest)
  }
  const sent = failure instanceof BrowserCdpLabActionError && failure.sent
  const reports = steps.map(reportOf)
  const progress = {
    done,
    ...(stopped ? { stopped, notRun: reports.slice(failure ? done + 1 : done) } : {}),
    ...(failure ? { failed: { ...reports[done], outcome: sent ? 'unknown' : 'not-sent' } } : {})
  }
  try {
    return { ...(await deliver({ page, action: 'snapshot' })), ...progress }
  } catch (error) {
    if (done === 0 && !sent) {
      throw failure ?? error
    }
    return { ...progress, unread: `화면을 읽지 못했습니다. ${messageOf(error)}` }
  }
}
