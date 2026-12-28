import type { WikiModelInput } from '../../../shared/git-sources/wiki-search-model'
import { embedWikiTexts } from './wiki-embedding-client'
import { WikiModelError } from './wiki-model-failure'
import { sectionInput, type IndexedSection } from './wiki-index-sections'
import type { WikiVector } from './wiki-vector-file'
import { splitWikiText } from './wiki-sections'

const BATCH_SECTIONS = 16
const BATCH_CHARS = 24_000
const BATCH_TIMEOUT_MS = 180_000
// A 512-token model takes this much of any language.
const SMALLEST_PART_CHARS = 200

export function* sectionBatches(sections: readonly IndexedSection[]): Generator<IndexedSection[]> {
  let batch: IndexedSection[] = []
  let chars = 0
  for (const section of sections) {
    const size = section.end - section.start
    if (batch.length === BATCH_SECTIONS || (batch.length > 0 && chars + size > BATCH_CHARS)) {
      yield batch
      batch = []
      chars = 0
    }
    batch.push(section)
    chars += size
  }
  if (batch.length > 0) {
    yield batch
  }
}

const isRejected = (error: unknown): boolean =>
  error instanceof WikiModelError && error.code === 'rejected'

function averageOf(vectors: readonly WikiVector[]): WikiVector {
  const sum = vectors[0]!.map((_, at) => vectors.reduce((total, vector) => total + vector[at]!, 0))
  const length = Math.sqrt(sum.reduce((total, value) => total + value * value, 0))
  return length > 0 ? sum.map((value) => value / length) : vectors[0]!
}

/** A server refuses a text over its limit. Its halves are asked instead, so no part goes unread. */
async function embedSection(
  model: WikiModelInput,
  section: IndexedSection,
  signal: AbortSignal
): Promise<WikiVector> {
  try {
    const options = { timeoutMs: BATCH_TIMEOUT_MS, signal }
    return (await embedWikiTexts(model, 'document', [sectionInput(section)], options))[0]!
  } catch (error) {
    const size = section.end - section.start
    if (!isRejected(error) || size <= SMALLEST_PART_CHARS) {
      throw error
    }
    const vectors: WikiVector[] = []
    for (const part of splitWikiText(section.page.text, section, Math.ceil(size / 2))) {
      vectors.push(await embedSection(model, { ...section, ...part }, signal))
    }
    return averageOf(vectors)
  }
}

export async function embedSections(
  model: WikiModelInput,
  sections: readonly IndexedSection[],
  signal: AbortSignal
): Promise<WikiVector[]> {
  try {
    const options = { timeoutMs: BATCH_TIMEOUT_MS, signal }
    return await embedWikiTexts(model, 'document', sections.map(sectionInput), options)
  } catch (error) {
    if (!isRejected(error)) {
      throw error
    }
  }
  // Servers also answer 400 for a model name they don't know; then cutting the text is no use.
  await embedWikiTexts(model, 'document', ['.'], { timeoutMs: BATCH_TIMEOUT_MS, signal })
  const vectors: WikiVector[] = []
  for (const section of sections) {
    vectors.push(await embedSection(model, section, signal))
  }
  return vectors
}
