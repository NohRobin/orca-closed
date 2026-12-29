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
import { readFile } from 'node:fs/promises'
import type { SessionOnlyCredentialStatus } from '../../shared/secure-storage/session-only-credential'
import {
  createSessionOnlyCredential,
  removeCredentialFile
} from '../credentials/session-only-credential'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'
import { homedir } from 'node:os'
import { join } from 'node:path'

type StoredOpenAiKey = {
  encryptedKeyBase64: string
}

const OPENAI_SPEECH_TOKEN_FILE = 'openai-speech-token.enc'
let cachedOpenAiSpeechApiKey: string | null = null
const session = createSessionOnlyCredential(
  getOpenAiKeyPath,
  (raw) => sealedKeyOfLegacyJson(raw) === null && classifyUnenvelopedCredential(raw) === 'plaintext'
)

export async function getOpenAiSpeechApiKeyStatus(): Promise<
  {
    configured: boolean
    protection: SecretAtRestProtection | null
  } & SessionOnlyCredentialStatus
> {
  const configured = await hasOpenAiSpeechApiKey()
  return {
    configured,
    protection: configured ? await getOpenAiSpeechApiKeyProtection() : null,
    ...session.status()
  }
}

function getOrcaDir(): string {
  return join(homedir(), '.orca')
}

export function getOpenAiKeyPath(): string {
  return join(getOrcaDir(), OPENAI_SPEECH_TOKEN_FILE)
}

/** The base64 ciphertext of the old JSON format; null for any other file. */
function sealedKeyOfLegacyJson(raw: Buffer): string | null {
  try {
    const parsed: Partial<StoredOpenAiKey> | null = JSON.parse(raw.toString('utf8'))
    const sealed = parsed?.encryptedKeyBase64
    return typeof sealed === 'string' && sealed !== '' ? sealed : null
  } catch {
    return null
  }
}

export async function hasOpenAiSpeechApiKey(): Promise<boolean> {
  if (session.value() !== null) {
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
  if (session.value() !== null) {
    return null
  }
  return inCredentialFileOrder(`${getOpenAiKeyPath()}.mutation`, async () => {
    // The legacy JSON wrapper only ever held base64 ciphertext, so it is sealed by shape.
    const raw = await readFile(getOpenAiKeyPath()).catch(() => null)
    if (raw && sealedKeyOfLegacyJson(raw) !== null) {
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
      const sealed = getSecretStore().encryptString(trimmed)
      await withFileTransactionLock(getOpenAiKeyPath(), () =>
        stageCredentialFile(getOpenAiKeyPath(), sealed)
      )
      session.forget()
      cachedOpenAiSpeechApiKey = trimmed
      return
    }

    console.warn(
      '[speech] secret encryption unavailable — keeping OpenAI speech key in memory for this session only'
    )
    await session.keep(trimmed)
    cachedOpenAiSpeechApiKey = trimmed
  })
}

export async function readOpenAiSpeechApiKey(): Promise<string> {
  return inCredentialFileOrder(`${getOpenAiKeyPath()}.mutation`, async () => {
    const sessionValue = session.value()
    if (sessionValue !== null) {
      return sessionValue
    }
    if (cachedOpenAiSpeechApiKey !== null) {
      return cachedOpenAiSpeechApiKey
    }

    const keyPath = getOpenAiKeyPath()
    if (!(await credentialFileExists(keyPath))) {
      throw new Error('OpenAI API key is not configured')
    }
    try {
      let raw = await readFile(keyPath)
      const legacySealed = sealedKeyOfLegacyJson(raw)
      if (legacySealed !== null) {
        cachedOpenAiSpeechApiKey = getSecretStore().decryptString(
          Buffer.from(legacySealed, 'base64')
        )
        return cachedOpenAiSpeechApiKey
      }
      if (getSecretStore().isEncryptionAvailable()) {
        let result = decryptOrLegacyPlaintext(raw)
        if (result.wasPlaintext && !(await sealPlaintextFile(keyPath, raw, result.value))) {
          raw = await readFile(keyPath)
          result = decryptOrLegacyPlaintext(raw)
        }
        // Plaintext stays uncached: the next read takes the sealed file or tries again.
        cachedOpenAiSpeechApiKey = result.wasPlaintext ? null : result.value
        return result.value
      }
      // Keep unmigrated plaintext uncached so encryption becoming available can seal it on the next read.
      return plaintextOnly(raw)
    } catch {
      throw new Error('OpenAI API key could not be decrypted')
    }
  })
}

/** False when another process replaced or deleted the file since `raw` was read. */
async function sealPlaintextFile(path: string, raw: Buffer, value: string): Promise<boolean> {
  try {
    const sealed = getSecretStore().encryptString(value)
    if (getSecretStore().decryptString(sealed) !== value) {
      return true
    }
    return await withFileTransactionLock(path, async () => {
      if (!(await credentialFileExists(path)) || !raw.equals(await readFile(path))) {
        return false
      }
      await stageCredentialFile(path, sealed, { durable: true })
      return true
    })
  } catch (error) {
    console.warn('[speech] Failed to re-encrypt legacy plaintext OpenAI speech key file', error)
    return true
  }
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
    session.forget()
    cachedOpenAiSpeechApiKey = null
    await removeCredentialFile(getOpenAiKeyPath())
  })
}
