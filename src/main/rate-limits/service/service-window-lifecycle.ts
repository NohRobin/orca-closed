import type { BrowserWindow } from 'electron'
import type { ActiveProviderState } from './service-types'

export function isWatchedRateLimitWindow(
  usageViewers: number,
  mainWindow: BrowserWindow | null
): boolean {
  if (usageViewers > 0) {
    return true
  }
  if (!mainWindow || mainWindow.isDestroyed()) {
    return false
  }
  return mainWindow.isVisible() && !mainWindow.isMinimized() && mainWindow.isFocused()
}

export function canBootstrapVisibleRateLimitWindow(
  mainWindow: BrowserWindow | null,
  activeProviders: readonly ActiveProviderState[]
): boolean {
  if (
    !mainWindow ||
    mainWindow.isDestroyed() ||
    !mainWindow.isVisible() ||
    mainWindow.isMinimized()
  ) {
    return false
  }
  return activeProviders.length > 0 && activeProviders.every(({ limits }) => limits === null)
}

export function bindRateLimitWindowListeners(
  mainWindow: BrowserWindow,
  handlers: {
    onFocus: () => void
    onVisible: () => void
    onPause: () => void
    onClosed: () => void
  }
): () => void {
  const detach = (): void => {
    mainWindow.removeListener('focus', handlers.onFocus)
    mainWindow.removeListener('show', handlers.onVisible)
    mainWindow.removeListener('restore', handlers.onVisible)
    mainWindow.removeListener('blur', handlers.onPause)
    mainWindow.removeListener('hide', handlers.onPause)
    mainWindow.removeListener('minimize', handlers.onPause)
    mainWindow.removeListener('closed', onClosed)
  }
  const onClosed = (): void => {
    detach()
    handlers.onClosed()
  }
  mainWindow.on('focus', handlers.onFocus)
  mainWindow.on('show', handlers.onVisible)
  mainWindow.on('restore', handlers.onVisible)
  mainWindow.on('blur', handlers.onPause)
  mainWindow.on('hide', handlers.onPause)
  mainWindow.on('minimize', handlers.onPause)
  mainWindow.on('closed', onClosed)
  return detach
}
