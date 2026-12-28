import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import type { GitSourceLeftOut } from '../../shared/git-sources/git-sources'
import { wikiLinks, type WikiOrigin } from '../../shared/git-sources/wiki-links'
import { visitWikiReferences } from '../../shared/git-sources/wiki-markdown'
import { writeSkillStateFile } from '../skills/transaction-state/skill-install-provenance'
import type { GitSourceEntry, GitSourceFiles } from './git-source-files'
import type { GitWikiPage } from './git-wiki-pages'

const MAX_FILE_BYTES = 512 * 1024
const MAX_TOTAL_BYTES = 8 * 1024 * 1024
const MAX_IMAGES = 256
const IMAGES_PER_TURN = 32
const MAX_PIXELS = 16_000_000

type ImageMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
type ImageEntry = { path: string; object: string; mime: ImageMime; size: number }
type ImageIndex = { images: ImageEntry[]; pages: Record<string, string[]> }
const indexFile = (folder: string): string => join(folder, 'wiki-images.json')
const blobFile = (folder: string, object: string): string => join(folder, 'wiki-images', object)

function checkedSize(width: number, height: number): boolean {
  return width > 0 && height > 0 && width * height <= MAX_PIXELS
}

/** Allow passive raster signatures only; never serve SVG or an HTML file as an image. */
export function wikiImageMime(bytes: Buffer): ImageMime | null {
  if (
    bytes.length >= 33 &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
    bytes.toString('ascii', 12, 16) === 'IHDR' &&
    checkedSize(bytes.readUInt32BE(16), bytes.readUInt32BE(20))
  ) {
    return 'image/png'
  }
  if (
    bytes.length >= 14 &&
    ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) &&
    checkedSize(bytes.readUInt16LE(6), bytes.readUInt16LE(8))
  ) {
    return 'image/gif'
  }
  if (bytes.length >= 12 && bytes.readUInt16BE(0) === 0xffd8) {
    for (let offset = 2; offset + 9 <= bytes.length && bytes[offset] === 0xff;) {
      const marker = bytes[offset + 1]!
      const length = bytes.readUInt16BE(offset + 2)
      if (length < 2 || marker === 0xda || offset + 2 + length > bytes.length) {
        break
      }
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) {
        return checkedSize(bytes.readUInt16BE(offset + 7), bytes.readUInt16BE(offset + 5))
          ? 'image/jpeg'
          : null
      }
      offset += length + 2
    }
  }
  if (
    bytes.length >= 30 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP' &&
    bytes.readUInt32LE(4) === bytes.length - 8
  ) {
    const format = bytes.toString('ascii', 12, 16)
    const dimensions =
      format === 'VP8X'
        ? [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)]
        : format === 'VP8L' && bytes[20] === 0x2f
          ? [1 + (bytes.readUInt16LE(21) & 0x3fff), 1 + ((bytes.readUInt32LE(21) >>> 14) & 0x3fff)]
          : format === 'VP8 ' && bytes.readUIntBE(23, 3) === 0x9d012a
            ? [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff]
            : null
    if (dimensions && checkedSize(dimensions[0]!, dimensions[1]!)) {
      return 'image/webp'
    }
  }
  return null
}

export async function readWikiImageIndex(folder: string): Promise<ImageIndex | null> {
  return readFile(indexFile(folder), 'utf8').then(
    (text) => JSON.parse(text),
    () => null
  )
}

type UsedImages = { wanted: Map<string, GitSourceEntry>; pages: Map<string, Set<string>> }

async function usedImages(
  origin: WikiOrigin,
  pages: readonly GitWikiPage[],
  entries: readonly GitSourceEntry[]
): Promise<UsedImages> {
  const available = new Map(
    entries
      .filter(({ kind }) => kind === 'file')
      .map((entry) => [entry.path.normalize('NFC'), entry])
  )
  const resolver = wikiLinks(pages, origin)
  const used: UsedImages = { wanted: new Map(), pages: new Map() }
  for (const [index, page] of pages.entries()) {
    if (index % 40 === 39) {
      await setImmediate()
    }
    visitWikiReferences(page.text, origin, (node) => {
      const path = node.type === 'image' ? resolver.imagePath(node.url, page) : null
      const entry = path ? available.get(path.normalize('NFC')) : undefined
      if (path && entry) {
        used.wanted.set(path, entry)
        used.pages.set(page.path, (used.pages.get(page.path) ?? new Set()).add(path))
      }
    })
  }
  return used
}

/** Saves the pictures the pages show, and says which of them it left out. */
export async function writeWikiImages(
  files: GitSourceFiles,
  folder: string,
  previousFolder: string | undefined,
  origin: WikiOrigin,
  pages: readonly GitWikiPage[],
  entries: readonly GitSourceEntry[]
): Promise<GitSourceLeftOut[]> {
  const used = await usedImages(origin, pages, entries)
  if (!used.wanted.size) {
    return []
  }
  const previous = previousFolder ? await readWikiImageIndex(previousFolder) : null
  const old = new Map(previous?.images.map((entry) => [entry.object, entry]))
  const objects = new Map<string, ImageEntry>()
  const reasons = new Map<string, GitSourceLeftOut['reason']>()
  let remaining = MAX_TOTAL_BYTES
  await mkdir(join(folder, 'wiki-images'), { mode: 0o700 })
  const download: GitSourceEntry[] = []
  const wanted = new Map([...used.wanted.values()].map((one) => [one.object, one])).values()
  for (const entry of [...wanted].slice(0, MAX_IMAGES)) {
    const saved = old.get(entry.object)
    if (
      saved &&
      previousFolder &&
      saved.size <= remaining &&
      (await copyFile(blobFile(previousFolder, entry.object), blobFile(folder, entry.object)).then(
        () => true,
        () => false
      ))
    ) {
      objects.set(entry.object, saved)
      remaining -= saved.size
    } else {
      download.push(entry)
    }
  }
  // In turns: Git tells a file's size only once it's here, and one huge batch could fail them all.
  for (let at = 0; at < download.length && remaining > 0; at += IMAGES_PER_TURN) {
    const turn = download.slice(at, at + IMAGES_PER_TURN)
    const limits = { maxFileBytes: MAX_FILE_BYTES, maxTotalBytes: remaining, allowPartial: true }
    const blobs = await files.read(turn, limits).catch(() => null)
    if (!blobs) {
      break
    }
    for (const { object, path } of turn) {
      const { bytes, size = 0 } = blobs.get(object) ?? {}
      const mime = bytes ? wikiImageMime(bytes) : null
      if (bytes && mime) {
        await writeFile(blobFile(folder, object), bytes, { mode: 0o600 })
        objects.set(object, { path, object, mime, size })
        remaining -= size
      } else if (bytes || size > MAX_FILE_BYTES) {
        reasons.set(object, bytes ? 'format' : 'file-size')
      }
    }
  }
  const images: ImageEntry[] = []
  const leftOut: GitSourceLeftOut[] = []
  for (const [path, { object }] of used.wanted) {
    const saved = objects.get(object)
    if (saved) {
      images.push({ ...saved, path })
    } else {
      leftOut.push({ path, reason: reasons.get(object) ?? 'limit' })
    }
  }
  const stored = new Set(images.map(({ path }) => path))
  await writeSkillStateFile(indexFile(folder), {
    images,
    pages: Object.fromEntries(
      [...used.pages].map(([path, refs]) => [path, [...refs].filter((ref) => stored.has(ref))])
    )
  })
  return leftOut
}

export async function readWikiImage(folder: string, path: string): Promise<string | null> {
  const index = await readWikiImageIndex(folder)
  const image = index?.images.find((entry) => entry.path === path)
  if (!image || !/^[a-f0-9]{40}$/.test(image.object)) {
    return null
  }
  const bytes = await readFile(blobFile(folder, image.object))
  const mime = bytes.length <= MAX_FILE_BYTES ? wikiImageMime(bytes) : null
  return mime ? `data:${mime};base64,${bytes.toString('base64')}` : null
}
