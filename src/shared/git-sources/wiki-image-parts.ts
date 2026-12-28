import type { WikiImageMime, WikiImagePart } from './git-wiki'

// A full-screen 4K screenshot is about 5 MB.
export const MAX_WIKI_IMAGE_BYTES = 5 * 1024 * 1024
// Base64 and then a relay's sealing still leave this under its 1 MB message limit. A multiple of 3, so
// the parts' base64 joins into the whole's.
export const WIKI_IMAGE_PART_BYTES = 384 * 1024

const MIMES: ReadonlySet<string> = new Set<WikiImageMime>([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/svg+xml'
])

/** Whether Orca shows, and so sends, a picture of this type and size. */
export const isWikiImage = ({ mime, size }: { mime: string; size: number }): boolean =>
  MIMES.has(mime) && Number.isSafeInteger(size) && size > 0 && size <= MAX_WIKI_IMAGE_BYTES

/** A picture as base64, read part by part; null when `read` has none. Throws on a host's wrong answer:
 *  a remote host's word on what it sends isn't trusted. */
export async function joinWikiImage(
  read: (offset: number) => Promise<WikiImagePart | null>
): Promise<{ mime: WikiImageMime; parts: string[] } | null> {
  const parts: string[] = []
  let first: WikiImagePart | undefined
  for (let offset = 0; !first || offset < first.size; offset += WIKI_IMAGE_PART_BYTES) {
    const part = await read(offset)
    if (!part) {
      return null
    }
    first ??= part
    const { mime, size, data } = part
    const length = Math.min(WIKI_IMAGE_PART_BYTES, size - offset)
    if (
      !isWikiImage(part) ||
      mime !== first.mime ||
      size !== first.size ||
      typeof data !== 'string' ||
      data.length !== Math.ceil(length / 3) * 4 ||
      atob(data).length !== length
    ) {
      throw new Error('not a wiki picture')
    }
    parts.push(data)
  }
  return { mime: first.mime, parts }
}
