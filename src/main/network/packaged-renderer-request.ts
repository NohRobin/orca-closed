import { app } from 'electron'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { windowOfSender } from '../window/app-window-registry'
import { isRendererDocumentNavigation } from '../window/security/renderer-document-navigation'

const ASSET_NAME = /^[\w@.-]+-[\w-]{8}\.(?:js|mjs|css|json|woff2|ttf|svg|png|webp|wasm)$/

export function isPackagedRendererRequest(
  details: Electron.OnBeforeRequestListenerDetails
): boolean {
  if (details.method !== 'GET' || !details.url.startsWith('file:///') || !app.isPackaged) {
    return false
  }
  const contents = details.webContents
  const entry = contents && windowOfSender(contents)
  if (entry?.trust !== 'full' || entry.window.webContents !== contents) {
    return false
  }
  const archive = app.getAppPath()
  if (basename(archive) !== 'app.asar') {
    return false
  }
  const root = pathToFileURL(join(archive, 'out', 'renderer')).href
  const document = `${root}/index.html`
  if (details.resourceType === 'mainFrame') {
    return details.url === document
  }

  // Match the raw Vite filename so encoded separators and Windows path aliases cannot escape assets.
  const assets = `${root}/assets/`
  return (
    details.resourceType !== 'subFrame' &&
    details.url.startsWith(assets) &&
    ASSET_NAME.test(details.url.slice(assets.length)) &&
    details.frame === contents.mainFrame &&
    isRendererDocumentNavigation(document, contents.mainFrame.url)
  )
}
