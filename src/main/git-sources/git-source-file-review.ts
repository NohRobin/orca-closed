// Line changes of an item's files, bounded so a large item still fits one reply.
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { structuredPatch } from 'diff'
import type { GitSourceDiffLine, GitSourceFileReview } from '../../shared/git-sources/git-sources'

const MAX_FILE_CHARS = 64 * 1024
const MAX_TOTAL_CHARS = 512 * 1024
const CONTEXT_LINES = 3

type ReviewFile = { bytes: Buffer; executable: boolean }

async function filesUnder(folder: string): Promise<Map<string, ReviewFile>> {
  const files = new Map<string, ReviewFile>()
  const visit = async (relative: string): Promise<void> => {
    for (const entry of await readdir(join(folder, relative), { withFileTypes: true })) {
      const path = relative ? `${relative}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        await visit(path)
      } else if (entry.isFile()) {
        const file = join(folder, path)
        files.set(path, {
          bytes: await readFile(file),
          executable: ((await stat(file)).mode & 0o111) !== 0
        })
      }
    }
  }
  await visit('')
  return files
}

function textOf(file: ReviewFile | undefined): string | null {
  if (!file) {
    return ''
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(file.bytes)
    return text.includes('\0') ? null : text.replace(/\r\n?/g, '\n')
  } catch {
    return null
  }
}

export function reviewText(before: string, after: string): GitSourceDiffLine[] {
  const { hunks } = structuredPatch('', '', before, after, '', '', { context: CONTEXT_LINES })
  return hunks.flatMap((hunk, index): GitSourceDiffLine[] => [
    ...(index > 0 ? [{ type: 'gap' as const, text: '' }] : []),
    ...hunk.lines
      .filter((line) => !line.startsWith('\\'))
      .map((line): GitSourceDiffLine => {
        const type = line[0] === '+' ? 'added' : line[0] === '-' ? 'removed' : 'context'
        return { type, text: line.slice(1) }
      })
  ])
}

export async function reviewFolders(
  beforeFolder: string | null,
  afterFolder: string | null
): Promise<GitSourceFileReview[]> {
  const none = new Map<string, ReviewFile>()
  const before = beforeFolder ? await filesUnder(beforeFolder) : none
  const after = afterFolder ? await filesUnder(afterFolder) : none
  let left = MAX_TOTAL_CHARS
  return [...new Set([...before.keys(), ...after.keys()])]
    .sort(
      (one, other) =>
        Number(other === 'SKILL.md') - Number(one === 'SKILL.md') || (one < other ? -1 : 1)
    )
    .flatMap((path): GitSourceFileReview[] => {
      const [old, next] = [before.get(path), after.get(path)]
      const [oldText, nextText] = [textOf(old), textOf(next)]
      const executable = (next ?? old)!.executable
      const sameMode = old?.executable === next?.executable
      const binary = oldText === null || nextText === null
      if (
        old &&
        next &&
        sameMode &&
        (binary ? old.bytes.equals(next.bytes) : oldText === nextText)
      ) {
        return []
      }
      const status = old ? (next ? 'changed' : 'removed') : 'added'
      if (binary) {
        return [{ path, status, executable, lines: null, truncated: false }]
      }
      const budget = Math.min(MAX_FILE_CHARS, left)
      const truncated = oldText.length > budget || nextText.length > budget
      const lines = reviewText(oldText.slice(0, budget), nextText.slice(0, budget))
      left = Math.max(0, left - lines.reduce((sum, { text }) => sum + text.length, 0))
      return [{ path, status, executable, lines, truncated }]
    })
}
