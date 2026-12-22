export type BrowserExtensionUpdate = {
  extensionId: string
  version: string
  url: string
  sha256: string | undefined
  size: number | undefined
}

export function compareExtensionVersions(a: string, b: string): number {
  const left = a.split('.').map((part) => Number.parseInt(part, 10) || 0)
  const right = b.split('.').map((part) => Number.parseInt(part, 10) || 0)
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference !== 0) {
      return Math.sign(difference)
    }
  }
  return 0
}

export function parseOmahaUpdateResponse(
  _text: string,
  _installedVersions: ReadonlyMap<string, string>
): BrowserExtensionUpdate[] {
  return []
}

export async function reviewHeldBrowserExtensionUpdate(
  _extensionId: string,
  _renderer?: Electron.WebContents
): Promise<void> {}

export async function checkForBrowserExtensionUpdates(): Promise<void> {}

export function startBrowserExtensionUpdateChecks(_options?: { runImmediately?: boolean }): void {}
