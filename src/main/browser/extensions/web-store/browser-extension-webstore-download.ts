import type { VerifiedCrx } from '../installation/browser-extension-crx'

export function isAllowedCrxDownloadUrl(_rawUrl: string): boolean {
  return false
}

export function isAllowedWebStoreIconUrl(_rawUrl: string): boolean {
  return false
}

export function chromeWebStoreCrxUrl(_extensionId: string, _chromeVersion?: string): string {
  throw new Error('Chrome Web Store downloads are disabled in this build.')
}

export async function downloadWebStoreCrx(
  _extensionId: string,
  _options?: {
    url?: string
    expectedSha256?: string
    signal?: AbortSignal
    onProgress?: (downloadedBytes: number, totalBytes: number | null) => void
  }
): Promise<VerifiedCrx> {
  throw new Error('Chrome Web Store downloads are disabled in this build.')
}

export async function fetchWebStoreIconDataUrl(
  _iconUrl: string,
  _signal?: AbortSignal
): Promise<string> {
  throw new Error('Chrome Web Store downloads are disabled in this build.')
}
