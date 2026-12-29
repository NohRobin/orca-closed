import * as z from 'zod'
import {
  WIKI_MODEL_PRESETS,
  isSameWikiModelServer,
  type WikiModelInput
} from '../../../shared/git-sources/wiki-search-model'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { createEncryptedApiKeyFileStore } from '../../credentials/encrypted-api-key-file-store'
import { assertInternalWikiModel, wikiModelUrl } from './wiki-embedding-client'
import { WikiModelError } from './wiki-model-failure'

// Address, model and key are sealed together, so a key can't be sent to an address it wasn't saved for.
const store = createEncryptedApiKeyFileStore({
  fileName: 'wiki-search-model.enc',
  envelopePrefix: 'orca-wiki-search-model:v1:',
  providerLabel: 'Wiki search model',
  logScope: 'git-sources'
})

export const wikiModelEnvelopeFile = store.envelopeFile
export const clearWikiModel = store.clear
export const wikiModelSessionStatus = store.sessionOnlyStatus

const Saved = lazyZodSchema(
  () =>
    z.object({
      baseUrl: z.string(),
      preset: z.enum(['kure-v3', 'arctic-ko', 'custom']),
      model: z.string().min(1),
      queryPrefix: z.string(),
      documentPrefix: z.string(),
      apiKey: z.string()
    }) satisfies z.ZodType<WikiModelInput>
)

/** Null when none is saved; throws `settings-unreadable` when this app can't open it. */
export async function readWikiModel(): Promise<WikiModelInput | null> {
  try {
    // The store caches what it read; another process may have removed the file since.
    const raw = (await store.has()) ? await store.read() : null
    return raw === null ? null : Saved.parse(JSON.parse(raw))
  } catch {
    throw new WikiModelError('settings-unreadable')
  }
}

/** What was typed, checked; a blank key stands for the saved one of the same address. */
export async function resolveWikiModelInput(input: WikiModelInput): Promise<WikiModelInput> {
  const baseUrl = input.baseUrl.trim()
  await assertInternalWikiModel(wikiModelUrl(baseUrl))
  const { queryPrefix, documentPrefix } =
    input.preset === 'custom' ? input : WIKI_MODEL_PRESETS[input.preset]
  const saved =
    input.apiKey.trim() || input.forgetKey ? null : await readWikiModel().catch(() => null)
  return {
    baseUrl,
    preset: input.preset,
    model: input.model.trim(),
    queryPrefix,
    documentPrefix,
    apiKey:
      input.apiKey.trim() ||
      (saved && isSameWikiModelServer(saved.baseUrl, baseUrl) ? saved.apiKey : '')
  }
}

export const saveWikiModel = (model: WikiModelInput): Promise<void> =>
  store.save(JSON.stringify(model))
