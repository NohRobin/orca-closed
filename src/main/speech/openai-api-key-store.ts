import {
  inCredentialFileOrder,
  credentialFileExists,
  stageCredentialFile
} from '../credentials/credential-file-io'
import { getSecretStore } from '../../shared/secure-storage/secret-store'
import { readCredentialFileProtection } from '../credentials/credential-file-protection'
import {
  classifyUnenvelopedCredential,
  type SecretAtRestProtection
} from '../../shared/secure-storage/secret-at-rest-protection'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

type StoredOpenAiKey = {
  encryptedKeyBase64: string
}

const OPENAI_SPEECH_TOKEN_FILE = 'openai-speech-token.enc'
let cachedOpenAiSpeechApiKey: string | null = null
let sessionOnlyOpenAiSpeechApiKey: string | null = null

export function isOpenAiSpeechApiKeySessionOnly(): boolean {
  return sessionOnlyOpenAiSpeechApiKey !== null
}

export async function getOpenAiSpeechApiKeyStatus(): Promise<{
  configured: boolean
  protection: SecretAtRestProtection | null
  sessionOnly?: boolean
}> {
  const configured = await hasOpenAiSpeechApiKey()
  return {
    configured,
    protection: configured ? await getOpenAiSpeechApiKeyProtection() : null,
    ...(configured && isOpenAiSpeechApiKeySessionOnly() ? { sessionOnly: true } : {})
  }
}

function getOrcaDir(): string {
  return join(homedir(), '.orca')
}

async function ensureOrcaDir(): Promise<void> {
  const dir = getOrcaDir()
  if (!(await credentialFileExists(dir))) {
    await mkdir(dir, { recursive: true })
  }
}

export function getOpenAiKeyPath(): string {
  return join(getOrcaDir(), OPENAI_SPEECH_TOKEN_FILE)
}

async function readLegacyJsonStoredOpenAiKey(): Promise<StoredOpenAiKey | null> {
  const keyPath = getOpenAiKeyPath()
  if (!(await credentialFileExists(keyPath))) {
    return null
  }
  try {
    const parsed: Partial<StoredOpenAiKey> = JSON.parse(await readFile(keyPath, 'utf8'))
    if (typeof parsed.encryptedKeyBase64 !== 'string' || parsed.encryptedKeyBase64 === '') {
      return null
    }
    return { encryptedKeyBase64: parsed.encryptedKeyBase64 }
  } catch {
    return null
  }
}

export async function hasOpenAiSpeechApiKey(): Promise<boolean> {
  if (sessionOnlyOpenAiSpeechApiKey !== null) {
    return true
  }
  // Existence checks avoid macOS keychain prompts during startup/settings refresh.
  return inCredentialFileOrder(`${getOpenAiKeyPath()}.mutation`, () =>
    credentialFileExists(getOpenAiKeyPath())
  )
}

/** Check host decryption: orcad may not open a desktop safeStorage key even when its file exists. */
export async function canReadOpenAiSpeechApiKey(): Promise<boolean> {
  if (!(await hasOpenAiSpeechApiKey())) {
    return false
  }
  try {
    await readOpenAiSpeechApiKey()
    return true
  } catch {
    return false
  }
}

/** Stored protection, or null when no key exists. */
export async function getOpenAiSpeechApiKeyProtection(): Promise<SecretAtRestProtection | null> {
  if (sessionOnlyOpenAiSpeechApiKey !== null) {
    return null
  }
  return inCredentialFileOrder(`${getOpenAiKeyPath()}.mutation`, async () => {
    // The legacy JSON wrapper only ever held base64 ciphertext, so it is sealed by shape.
    if (await readLegacyJsonStoredOpenAiKey()) {
      return 'sealed'
    }
    return readCredentialFileProtection(getOpenAiKeyPath())
  })
}

export async function saveOpenAiSpeechApiKey(apiKey: string): Promise<void> {
  return inCredentialFileOrder(`${getOpenAiKeyPath()}.mutation`, async () => {
    const trimmed = apiKey.trim()
    if (!trimmed) {
      throw new Error('OpenAI API key is required')
    }
    if (getSecretStore().isEncryptionAvailable()) {
      await ensureOrcaDir()
      sessionOnlyOpenAiSpeechApiKey = null
      await stageCredentialFile(getOpenAiKeyPath(), getSecretStore().encryptString(trimmed))
      cachedOpenAiSpeechApiKey = trimmed
      return
    }

    console.warn(
      '[speech] secret encryption unavailable — keeping OpenAI speech key in memory for this session only'
    )
    await rm(getOpenAiKeyPath(), { force: true })
    sessionOnlyOpenAiSpeechApiKey = trimmed
    cachedOpenAiSpeechApiKey = trimmed
  })
}

export async function readOpenAiSpeechApiKey(): Promise<string> {
  return inCredentialFileOrder(`${getOpenAiKeyPath()}.mutation`, async () => {
    if (sessionOnlyOpenAiSpeechApiKey !== null) {
      return sessionOnlyOpenAiSpeechApiKey
    }
    if (cachedOpenAiSpeechApiKey !== null) {
      return cachedOpenAiSpeechApiKey
    }

    const keyPath = getOpenAiKeyPath()
    if (!(await credentialFileExists(keyPath))) {
      throw new Error('OpenAI API key is not configured')
    }
    try {
      const raw = await readFile(keyPath)
      const legacyJson = await readLegacyJsonStoredOpenAiKey()
      if (legacyJson) {
        cachedOpenAiSpeechApiKey = getSecretStore().decryptString(
          Buffer.from(legacyJson.encryptedKeyBase64, 'base64')
        )
        return cachedOpenAiSpeechApiKey
      }
      if (getSecretStore().isEncryptionAvailable()) {
        const result = decryptOrLegacyPlaintext(raw)
        if (result.wasPlaintext) {
          try {
            const sealed = getSecretStore().encryptString(result.value)
            if (getSecretStore().decryptString(sealed) === result.value) {
              await stageCredentialFile(keyPath, sealed, { durable: true, createDirectory: true })
            }
          } catch (error) {
            console.warn(
              '[speech] Failed to re-encrypt legacy plaintext OpenAI speech key file',
              error
            )
          }
        }
        cachedOpenAiSpeechApiKey = result.value
        return cachedOpenAiSpeechApiKey
      }
      // Keep unmigrated plaintext uncached so encryption becoming available can seal it on the next read.
      return plaintextOnly(raw)
    } catch {
      throw new Error('OpenAI API key could not be decrypted')
    }
  })
}

// Without sealing, another store's ciphertext cannot be a usable key.
function plaintextOnly(raw: Buffer): string {
  if (classifyUnenvelopedCredential(raw) !== 'plaintext') {
    throw new Error('sealed by another secret store')
  }
  return raw.toString('utf8')
}

// Keys saved before sealing remain plaintext until migration or re-save.
function decryptOrLegacyPlaintext(raw: Buffer): { value: string; wasPlaintext: boolean } {
  try {
    return { value: getSecretStore().decryptString(raw), wasPlaintext: false }
  } catch (error) {
    if (classifyUnenvelopedCredential(raw) === 'plaintext') {
      return { value: raw.toString('utf8'), wasPlaintext: true }
    }
    throw error
  }
}

export async function clearOpenAiSpeechApiKey(): Promise<void> {
  return inCredentialFileOrder(`${getOpenAiKeyPath()}.mutation`, async () => {
    sessionOnlyOpenAiSpeechApiKey = null
    cachedOpenAiSpeechApiKey = null
    await rm(getOpenAiKeyPath(), { force: true })
  })
}
