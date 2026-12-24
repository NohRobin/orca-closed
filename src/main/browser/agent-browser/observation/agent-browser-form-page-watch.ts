import type { WebContents } from 'electron'
import {
  getBrowserJavaScriptDialog,
  onBrowserJavaScriptDialogOpened
} from '../../guest-lifecycle/prompts/browser-javascript-dialogs'

export type FormPageWatch = {
  /** Why the page is no longer the one the fields were found on, or null while it is. */
  change: () => string | null
  stop: () => void
}

/** Latches the first navigation, route change or dialog, so later fields never land on another screen. */
export function watchFormPage(wc: WebContents): FormPageWatch {
  const url = wc.getURL()
  let change: string | null = null
  const onNavigation = (
    details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>
  ): void => {
    if (details.isMainFrame) {
      change ??= details.isSameDocument ? 'the page changed its URL' : 'the page started navigating'
    }
  }
  wc.on('did-start-navigation', onNavigation)
  // Answering the dialog resumes the page, but its caller was already told the command was cut short.
  const stopDialogs = onBrowserJavaScriptDialogOpened(wc.id, () => {
    change ??= 'the page opened a dialog'
  })
  return {
    change: () => {
      if (wc.isDestroyed()) {
        return 'the page closed'
      }
      if (wc.getURL() !== url) {
        change ??= 'the page changed its URL'
      }
      if (getBrowserJavaScriptDialog(wc.id)) {
        change ??= 'the page opened a dialog'
      }
      return change
    },
    stop: () => {
      stopDialogs()
      if (!wc.isDestroyed()) {
        wc.removeListener('did-start-navigation', onNavigation)
      }
    }
  }
}
