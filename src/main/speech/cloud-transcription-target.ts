import type { SpeechModelProvider } from '../../shared/speech/speech-types'
import { getCatalogModel } from './model-catalog'
import {
  canReadOpenAiCompatibleSpeechProvider,
  hasOpenAiCompatibleSpeechProvider,
  readOpenAiCompatibleSpeechProvider
} from './openai-compatible-speech-provider-store'
import { openAiCompatibleTranscriptionUrl } from '../../shared/speech/openai-compatible-endpoint'

export const OPENAI_TRANSCRIPTION_URL = ''

export type CloudTranscriptionTarget = {
  url: string
  model: string
  /** Empty when the server takes no key. */
  apiKey: string
  /** Names the service in errors. */
  label: string
}

export async function hasCloudSpeechCredentials(provider: SpeechModelProvider): Promise<boolean> {
  return provider === 'openai-compatible' ? await hasOpenAiCompatibleSpeechProvider() : false
}

/** Headless hosts can't raise keychain prompts, so their readiness verifies decryption. */
export async function canReadCloudSpeechCredentials(
  provider: SpeechModelProvider
): Promise<boolean> {
  return provider === 'openai-compatible' ? await canReadOpenAiCompatibleSpeechProvider() : false
}

/** Reads the key (and the compatible provider's URL) only when audio is ready to upload. */
export async function resolveCloudTranscriptionTarget(
  modelId: string
): Promise<CloudTranscriptionTarget> {
  if (getCatalogModel(modelId)?.provider === 'openai-compatible') {
    const provider = await readOpenAiCompatibleSpeechProvider()
    if (!provider) {
      throw new Error('The OpenAI-compatible speech provider is not set up')
    }
    const url = openAiCompatibleTranscriptionUrl(provider.baseUrl)
    return { url, model: provider.model, apiKey: provider.apiKey, label: new URL(url).host }
  }
  throw new Error(
    'Public OpenAI speech transcription is disabled in this build; configure an internal OpenAI-compatible speech endpoint instead.'
  )
}
