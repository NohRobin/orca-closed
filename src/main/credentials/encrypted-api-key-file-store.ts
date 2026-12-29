import type { BigIntStats } from 'node:fs'
import { getSecretStore } from '../../shared/secure-storage/secret-store'
import { readFile, stat } from 'node:fs/promises'
import {
  credentialFileExists,
  hardenCredentialFile,
  inCredentialFileOrder,
  stageCredentialFile
} from './credential-file-io'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { isUnreadableError } from '../../shared/secure-storage/secure-file'
import type { SecretAtRestProtection } from '../../shared/secure-storage/secret-at-rest-protection'
import { fileStatSignature } from '../filesystem/file-stat-signature'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'
import type { SessionOnlyCredentialStatus } from '../../shared/secure-storage/session-only-credential'
import { ApiKeyFileUnreadableError } from './api-key-file-unreadable-error'
import { createSessionOnlyCredential, removeCredentialFile } from './session-only-credential'

type EncryptedApiKeyFileStore = {
  /** Envelope location and prefix used by orcad's plaintext migration. */
  envelopeFile: () => { path: string; envelopePrefix: string }
  protection: () => Promise<SecretAtRestProtection | null>
  sessionOnlyStatus: () => SessionOnlyCredentialStatus
  has: () => Promise<boolean>
  save: (key: string) => Promise<void>
  read: () => Promise<string | null>
  clear: () => Promise<void>
}

export function createEncryptedApiKeyFileStore({
  fileName,
  envelopePrefix,
  providerLabel,
  logScope
}: {
  fileName: string
  envelopePrefix: string
  providerLabel: string
  logScope: string
}): EncryptedApiKeyFileStore {
  type CachedApiKey = {
    path: string
    signature: string
    value: string
  }

  let cachedApiKey: CachedApiKey | null = null
  const session = createSessionOnlyCredential(getApiKeyPath, (raw) =>
    raw.toString('utf8').startsWith(`${envelopePrefix}plaintext:`)
  )
  let warnedStatusHardenFailure = false

  type ApiKeyEnvelope = {
    kind: 'encrypted' | 'plaintext'
    payload: Buffer
  }

  function getOrcaDir(): string {
    return join(homedir(), '.orca')
  }

  function getApiKeyPath(): string {
    return join(getOrcaDir(), fileName)
  }

  function keyFileSignature(stats: BigIntStats): string | null {
    // Skip stat-only caching on filesystems without stable inodes (e.g. FAT32/synthetic mounts).
    if (stats.ino === 0n) {
      return null
    }
    return `${fileStatSignature(stats)}:${stats.birthtimeNs}`
  }

  async function statKeyFile(
    keyPath: string
  ): Promise<{ exists: false } | { exists: true; signature: string | null }> {
    try {
      const stats = await stat(keyPath, { bigint: true })
      return { exists: true, signature: keyFileSignature(stats) }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return { exists: false }
      }
      cachedApiKey = null
      if (isUnreadableError(error)) {
        console.warn(`[${logScope}] failed to read API key file`, error)
        throw new ApiKeyFileUnreadableError(`${providerLabel} API key file could not be read`)
      }
      throw error
    }
  }

  function encodeApiKeyEnvelope(kind: ApiKeyEnvelope['kind'], payload: Buffer): string {
    return `${envelopePrefix}${kind}:${payload.toString('base64')}`
  }

  function decodeApiKeyEnvelope(raw: Buffer): ApiKeyEnvelope {
    const text = raw.toString('utf8')
    if (!text.startsWith(envelopePrefix)) {
      throw new Error(`${providerLabel} API key could not be decrypted`)
    }
    const rest = text.slice(envelopePrefix.length)
    const separator = rest.indexOf(':')
    if (separator === -1) {
      throw new Error(`${providerLabel} API key could not be decrypted`)
    }
    const kind = rest.slice(0, separator)
    if (kind !== 'encrypted' && kind !== 'plaintext') {
      throw new Error(`${providerLabel} API key could not be decrypted`)
    }
    return {
      kind,
      payload: Buffer.from(rest.slice(separator + 1), 'base64')
    }
  }

  function readEnvelope(envelope: ApiKeyEnvelope): string {
    if (envelope.kind === 'plaintext') {
      return envelope.payload.toString('utf8')
    }
    if (!getSecretStore().isEncryptionAvailable()) {
      throw new Error(`${providerLabel} API key could not be decrypted`)
    }
    return getSecretStore().decryptString(envelope.payload)
  }

  async function has(): Promise<boolean> {
    if (session.value() !== null) {
      return true
    }
    const keyPath = getApiKeyPath()
    if (!(await credentialFileExists(keyPath))) {
      cachedApiKey = null
      return false
    }
    try {
      await hardenCredentialFile(keyPath)
    } catch (error) {
      if (!warnedStatusHardenFailure) {
        warnedStatusHardenFailure = true
        console.warn(
          `[${logScope}] Failed to harden ${providerLabel} API key file while checking status`,
          error
        )
      }
    }
    return true
  }

  async function protection(): Promise<SecretAtRestProtection | null> {
    if (session.value() !== null) {
      return null
    }
    const path = getApiKeyPath()
    if (!(await credentialFileExists(path))) {
      cachedApiKey = null
      return null
    }
    try {
      const envelope = decodeApiKeyEnvelope(await readFile(path))
      return envelope.kind === 'plaintext' ? 'plaintext' : 'sealed'
    } catch {
      return null
    }
  }

  async function save(key: string): Promise<void> {
    const trimmed = key.trim()
    if (!trimmed) {
      throw new Error(`${providerLabel} API key is required`)
    }
    // Leave cache empty after write so a concurrent writer in another process cannot be pinned to stale plaintext.
    cachedApiKey = null
    if (getSecretStore().isEncryptionAvailable()) {
      const envelope = encodeApiKeyEnvelope('encrypted', getSecretStore().encryptString(trimmed))
      await withFileTransactionLock(getApiKeyPath(), () =>
        stageCredentialFile(getApiKeyPath(), envelope, { durable: true, createDirectory: true })
      )
      session.forget()
      return
    }
    console.warn(
      `[${logScope}] safeStorage encryption unavailable — keeping ${providerLabel} API key in memory for this session only`
    )
    await session.keep(trimmed)
  }

  /** False when another process replaced or deleted the file since `raw` was read. */
  async function sealPlaintextEnvelopeIfPossible(
    keyPath: string,
    raw: Buffer,
    value: string
  ): Promise<boolean> {
    if (!getSecretStore().isEncryptionAvailable()) {
      return true
    }
    try {
      const sealed = getSecretStore().encryptString(value)
      if (getSecretStore().decryptString(sealed) !== value) {
        throw new Error('sealed value did not read back')
      }
      return await withFileTransactionLock(keyPath, async () => {
        if (!(await credentialFileExists(keyPath)) || !raw.equals(await readFile(keyPath))) {
          return false
        }
        await stageCredentialFile(keyPath, encodeApiKeyEnvelope('encrypted', sealed), {
          durable: true
        })
        return true
      })
    } catch (error) {
      console.warn(
        `[${logScope}] Failed to re-encrypt legacy plaintext ${providerLabel} API key file`,
        error
      )
      return true
    }
  }

  async function read(): Promise<string | null> {
    const sessionValue = session.value()
    if (sessionValue !== null) {
      return sessionValue
    }
    const keyPath = getApiKeyPath()
    const current = await statKeyFile(keyPath)
    if (!current.exists) {
      cachedApiKey = null
      return null
    }
    if (
      current.signature !== null &&
      cachedApiKey !== null &&
      cachedApiKey.path === keyPath &&
      cachedApiKey.signature === current.signature
    ) {
      return cachedApiKey.value
    }

    cachedApiKey = null
    // Keep permission failures distinct from decryption failures.
    try {
      await hardenCredentialFile(keyPath)
    } catch (error) {
      console.warn(
        `[${logScope}] Failed to harden ${providerLabel} API key file while reading`,
        error
      )
    }

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const before = await statKeyFile(keyPath)
      if (!before.exists) {
        return null
      }
      let raw: Buffer | null = null
      let envelope: ApiKeyEnvelope
      let value: string
      try {
        raw = await readFile(keyPath)
        envelope = decodeApiKeyEnvelope(raw)
        value = readEnvelope(envelope)
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (raw === null && (code === 'ENOENT' || code === 'ENOTDIR')) {
          return null
        }
        if (raw === null && isUnreadableError(error)) {
          console.warn(`[${logScope}] failed to read API key file`, error)
          throw new ApiKeyFileUnreadableError(`${providerLabel} API key file could not be read`)
        }
        if (attempt === 0 && before.signature !== null) {
          const after = await statKeyFile(keyPath)
          if (!after.exists) {
            return null
          }
          if (after.signature !== before.signature) {
            continue
          }
        }
        console.error(`[${logScope}] failed to decode/decrypt API key`, error)
        throw new Error(`${providerLabel} API key could not be decrypted`)
      }
      if (envelope.kind === 'plaintext') {
        if (!(await sealPlaintextEnvelopeIfPossible(keyPath, raw, value)) && attempt === 0) {
          continue
        }
        // Uncached: the next read takes the sealed file, or seals it once encryption is available.
        return value
      }
      if (before.signature === null) {
        return value
      }
      const after = await statKeyFile(keyPath)
      if (!after.exists) {
        return null
      }
      if (after.signature === before.signature) {
        cachedApiKey = { path: keyPath, signature: before.signature, value }
        return value
      }
      if (attempt === 1) {
        return value
      }
    }
    return null
  }

  async function clear(): Promise<void> {
    session.forget()
    cachedApiKey = null
    await removeCredentialFile(getApiKeyPath())
  }

  return {
    has: () => inCredentialFileOrder(getApiKeyPath(), has),
    save: (key) => inCredentialFileOrder(getApiKeyPath(), () => save(key)),
    read: () => inCredentialFileOrder(getApiKeyPath(), read),
    clear: () => inCredentialFileOrder(getApiKeyPath(), clear),
    protection: () => inCredentialFileOrder(getApiKeyPath(), protection),
    sessionOnlyStatus: session.status,
    envelopeFile: () => ({ path: getApiKeyPath(), envelopePrefix })
  }
}
