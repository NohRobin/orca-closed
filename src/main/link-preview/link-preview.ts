import type { LinkPreviewRequest, LinkPreviewResult } from '../../shared/browser/link-preview'

const UNAVAILABLE: LinkPreviewResult = { kind: 'unavailable' }

export function getLinkPreview(_request: LinkPreviewRequest): Promise<LinkPreviewResult> {
  return Promise.resolve(UNAVAILABLE)
}

export function clearLinkPreviewCacheForTest(): void {}
