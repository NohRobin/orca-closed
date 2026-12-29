import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type * as Os from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _resetSecretStoreForTests, setSecretStore } from '../../shared/secure-storage/secret-store'

const homeState = vi.hoisted(() => ({ dir: '' }))

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof Os>()
  return {
    ...actual,
    homedir: () => homeState.dir
  }
})

import { withFileTransactionLock } from '../filesystem/file-transaction-lock'
import { createEncryptedApiKeyFileStore } from './encrypted-api-key-file-store'

function createStoreInstance() {
  return createEncryptedApiKeyFileStore({
    fileName: 'deepseek-api-key.enc',
    envelopePrefix: 'orca-deepseek-api-key:v1:',
    providerLabel: 'DeepSeek',
    logScope: 'deepseek'
  })
}

describe('createEncryptedApiKeyFileStore cross-process invalidation', () => {
  let decryptCalls = 0

  beforeEach(() => {
    homeState.dir = mkdtempSync(join(tmpdir(), 'orca-key-store-'))
    decryptCalls = 0
    setSecretStore({
      isEncryptionAvailable: () => true,
      encryptString: (plaintext) => Buffer.from(`sealed:${plaintext}`, 'utf8'),
      decryptString: (ciphertext) => {
        decryptCalls += 1
        const text = ciphertext.toString('utf8')
        if (!text.startsWith('sealed:')) {
          throw new Error('foreign ciphertext')
        }
        return text.slice('sealed:'.length)
      },
      describeProtectionGap: () => null
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    _resetSecretStoreForTests()
    vi.restoreAllMocks()
    rmSync(homeState.dir, { recursive: true, force: true })
  })

  it('invalidates cached plaintext on cross-process forget, rotation, and foreign reseal while caching unchanged reads', async () => {
    const processA = createStoreInstance()
    const processB = createStoreInstance()

    await processB.save('sk-initial-001')
    expect(await processA.read()).toBe('sk-initial-001')
    expect(decryptCalls).toBe(1)

    // Unchanged disk file hits the stat-validated cache without re-decrypting.
    expect(await processA.read()).toBe('sk-initial-001')
    expect(decryptCalls).toBe(1)

    // Cross-process Forget: Process B deletes the shared file; Process A returns null immediately.
    await processB.clear()
    expect(await processA.read()).toBeNull()

    // Cross-process Rotation: Process A caches key-1, Process B rotates to key-2 (same length).
    await processB.save('sk-rotated-001')
    expect(await processA.read()).toBe('sk-rotated-001')
    const decryptsAfterFirstRotationRead = decryptCalls
    expect(await processA.read()).toBe('sk-rotated-001')
    expect(decryptCalls).toBe(decryptsAfterFirstRotationRead)

    await processB.save('sk-rotated-002')
    expect(await processA.read()).toBe('sk-rotated-002')
    expect(decryptCalls).toBe(decryptsAfterFirstRotationRead + 1)

    // Cross-process Forget + Re-save with same-length key.
    await processB.clear()
    await processB.save('sk-rotated-003')
    expect(await processA.read()).toBe('sk-rotated-003')

    // Cross-process replacement with foreign ciphertext must reject rather than returning the old cached key.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    writeFileSync(
      processA.envelopeFile().path,
      `orca-deepseek-api-key:v1:encrypted:${Buffer.from('other-app-seal', 'utf8').toString('base64')}`,
      'utf8'
    )
    await expect(processA.read()).rejects.toThrow('DeepSeek API key could not be decrypted')
    await expect(processA.read()).rejects.toThrow('DeepSeek API key could not be decrypted')
    errorSpy.mockRestore()
  })

  it('never writes plaintext to disk when OS encryption is unavailable and keeps keys in memory for this session only', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    setSecretStore({
      isEncryptionAvailable: () => false,
      encryptString: () => {
        throw new Error('encryption unavailable')
      },
      decryptString: () => {
        throw new Error('encryption unavailable')
      },
      describeProtectionGap: () => 'no OS keyring'
    })

    const store = createStoreInstance()
    await store.save('sk-session-only-secret')

    // Zero plaintext bytes written to disk.
    expect(existsSync(store.envelopeFile().path)).toBe(false)
    expect(store.sessionOnlyStatus()).toEqual({ sessionOnly: true })
    expect(await store.has()).toBe(true)
    expect(await store.read()).toBe('sk-session-only-secret')

    // A fresh process (simulating restart) sees no persisted key on disk.
    const afterRestart = createStoreInstance()
    expect(afterRestart.sessionOnlyStatus()).toEqual({})
    expect(await afterRestart.has()).toBe(false)
    expect(await afterRestart.read()).toBeNull()

    await store.clear()
    expect(store.sessionOnlyStatus()).toEqual({})
    expect(await store.has()).toBe(false)
    warnSpy.mockRestore()
  })

  it('reads legacy plaintext key files and re-encrypts them in place once OS encryption becomes available', async () => {
    let encryptionAvailable = false
    setSecretStore({
      isEncryptionAvailable: () => encryptionAvailable,
      encryptString: (plaintext) => Buffer.from(`sealed:${plaintext}`, 'utf8'),
      decryptString: (ciphertext) => {
        const text = ciphertext.toString('utf8')
        if (!text.startsWith('sealed:')) {
          throw new Error('foreign ciphertext')
        }
        return text.slice('sealed:'.length)
      },
      describeProtectionGap: () => (encryptionAvailable ? null : 'no OS keyring')
    })

    const store = createStoreInstance()
    const keyPath = store.envelopeFile().path
    mkdirSync(join(homeState.dir, '.orca'), { recursive: true })
    const legacyPlaintext = `orca-deepseek-api-key:v1:plaintext:${Buffer.from('sk-legacy-plain', 'utf8').toString('base64')}`
    writeFileSync(keyPath, legacyPlaintext, 'utf8')

    // Still readable while encryption is unavailable.
    expect(await store.read()).toBe('sk-legacy-plain')
    expect(readFileSync(keyPath, 'utf8')).toBe(legacyPlaintext)

    // Once OS encryption becomes available, reading migrates the file to encrypted and leaves no plaintext.
    encryptionAvailable = true
    expect(await store.read()).toBe('sk-legacy-plain')
    const migratedOnDisk = readFileSync(keyPath, 'utf8')
    expect(migratedOnDisk.startsWith('orca-deepseek-api-key:v1:encrypted:')).toBe(true)
    expect(migratedOnDisk).not.toContain('plaintext:')
    expect(migratedOnDisk).not.toContain('sk-legacy-plain')
    expect(await store.protection()).toBe('sealed')

    // Readable after restart from the encrypted file.
    const afterRestart = createStoreInstance()
    expect(await afterRestart.read()).toBe('sk-legacy-plain')
  })

  it('without OS encryption keeps the encrypted file for the next run and drops a plaintext one', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let encryptionAvailable = true
    setSecretStore({
      isEncryptionAvailable: () => encryptionAvailable,
      encryptString: (plaintext) => Buffer.from(`sealed:${plaintext}`, 'utf8'),
      decryptString: (ciphertext) => ciphertext.toString('utf8').slice('sealed:'.length),
      describeProtectionGap: () => null
    })
    const store = createStoreInstance()
    const keyPath = store.envelopeFile().path
    await store.save('sk-saved')
    const encrypted = readFileSync(keyPath, 'utf8')

    encryptionAvailable = false
    await store.save('sk-this-run')
    expect(await store.read()).toBe('sk-this-run')
    expect(store.sessionOnlyStatus()).toEqual({ sessionOnly: true, savedCopy: 'kept' })
    expect(readFileSync(keyPath, 'utf8')).toBe(encrypted)
    encryptionAvailable = true
    expect(await createStoreInstance().read()).toBe('sk-saved')

    // Deleting is the user's own choice, so the file goes too.
    await store.clear()
    expect(existsSync(keyPath)).toBe(false)
    expect(await store.read()).toBeNull()

    encryptionAvailable = false
    writeFileSync(
      keyPath,
      `orca-deepseek-api-key:v1:plaintext:${Buffer.from('sk-legacy').toString('base64')}`
    )
    await store.save('sk-this-run')
    expect(existsSync(keyPath)).toBe(false)
    expect(store.sessionOnlyStatus()).toEqual({ sessionOnly: true, savedCopy: 'removed' })
    warnSpy.mockRestore()
  })

  it('does not put a migrated key back over what another process saved meanwhile', async () => {
    const store = createStoreInstance()
    const keyPath = store.envelopeFile().path
    const encrypted = (key: string) =>
      `orca-deepseek-api-key:v1:encrypted:${Buffer.from(`sealed:${key}`).toString('base64')}`
    mkdirSync(join(homeState.dir, '.orca'), { recursive: true })
    writeFileSync(
      keyPath,
      `orca-deepseek-api-key:v1:plaintext:${Buffer.from('sk-legacy').toString('base64')}`
    )
    setSecretStore({
      isEncryptionAvailable: () => true,
      encryptString: (plaintext) => {
        // Another process saves right after this one read the plaintext.
        writeFileSync(keyPath, encrypted('sk-newer'))
        return Buffer.from(`sealed:${plaintext}`)
      },
      decryptString: (ciphertext) => ciphertext.toString('utf8').slice('sealed:'.length),
      describeProtectionGap: () => null
    })
    expect(await store.read()).toBe('sk-newer')
    expect(readFileSync(keyPath, 'utf8')).toBe(encrypted('sk-newer'))
  })

  it('waits for the process that holds the file before replacing it', async () => {
    const store = createStoreInstance()
    const keyPath = store.envelopeFile().path
    await store.save('sk-old')
    let saved = false
    let saving: Promise<void> | undefined
    await withFileTransactionLock(keyPath, async () => {
      saving = store.save('sk-new').then(() => {
        saved = true
      })
      await new Promise((resolve) => setTimeout(resolve, 100))
      expect(saved).toBe(false)
    })
    await saving
    expect(await store.read()).toBe('sk-new')
  })
})
