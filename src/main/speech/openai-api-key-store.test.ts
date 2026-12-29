import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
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

import {
  clearOpenAiSpeechApiKey,
  getOpenAiKeyPath,
  getOpenAiSpeechApiKeyProtection,
  getOpenAiSpeechApiKeyStatus,
  hasOpenAiSpeechApiKey,
  readOpenAiSpeechApiKey,
  saveOpenAiSpeechApiKey
} from './openai-api-key-store'

describe('openai-api-key-store no-plaintext policy', () => {
  beforeEach(async () => {
    homeState.dir = mkdtempSync(join(tmpdir(), 'orca-openai-speech-key-'))
    await clearOpenAiSpeechApiKey()
  })

  afterEach(async () => {
    await clearOpenAiSpeechApiKey()
    _resetSecretStoreForTests()
    vi.restoreAllMocks()
    rmSync(homeState.dir, { recursive: true, force: true })
  })

  it('keeps the key in memory only when OS encryption is unavailable and never writes plaintext to disk', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    setSecretStore({
      isEncryptionAvailable: () => false,
      encryptString: () => {
        throw new Error('unavailable')
      },
      decryptString: () => {
        throw new Error('unavailable')
      },
      describeProtectionGap: () => 'no OS keyring'
    })

    await saveOpenAiSpeechApiKey('sk-speech-session-only')
    expect(existsSync(getOpenAiKeyPath())).toBe(false)
    expect(await getOpenAiSpeechApiKeyStatus()).toMatchObject({ sessionOnly: true })
    expect(await hasOpenAiSpeechApiKey()).toBe(true)
    expect(await readOpenAiSpeechApiKey()).toBe('sk-speech-session-only')
    expect(await getOpenAiSpeechApiKeyProtection()).toBeNull()
    warnSpy.mockRestore()
  })

  it('reads legacy plaintext keys and re-encrypts them once OS encryption becomes available', async () => {
    let available = false
    setSecretStore({
      isEncryptionAvailable: () => available,
      encryptString: (plaintext) =>
        Buffer.concat([Buffer.from([0x00, 0x01]), Buffer.from(plaintext, 'utf8')]),
      decryptString: (ciphertext) => {
        if (ciphertext[0] !== 0x00 || ciphertext[1] !== 0x01) {
          throw new Error('not sealed')
        }
        return ciphertext.subarray(2).toString('utf8')
      },
      describeProtectionGap: () => (available ? null : 'no OS keyring')
    })

    mkdirSync(join(homeState.dir, '.orca'), { recursive: true })
    writeFileSync(getOpenAiKeyPath(), 'sk-legacy-speech-key', 'utf8')

    // Readable while encryption is unavailable.
    expect(await readOpenAiSpeechApiKey()).toBe('sk-legacy-speech-key')
    expect(readFileSync(getOpenAiKeyPath(), 'utf8')).toBe('sk-legacy-speech-key')

    // Once encryption becomes available, reading re-encrypts in place and leaves no plaintext.
    available = true
    expect(await readOpenAiSpeechApiKey()).toBe('sk-legacy-speech-key')
    const raw = readFileSync(getOpenAiKeyPath())
    expect(raw[0]).toBe(0x00)
    expect(raw[1]).toBe(0x01)
    expect(await getOpenAiSpeechApiKeyProtection()).toBe('sealed')
  })

  it.each([
    ['sealed bytes', Buffer.from([0x00, 0x01, 0x41]), 'kept'],
    ['the old JSON format', Buffer.from('{"encryptedKeyBase64":"AAFB"}'), 'kept'],
    ['plaintext', Buffer.from('sk-legacy'), 'removed']
  ])('without OS encryption leaves %s as it should', async (_name, saved, savedCopy) => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    setSecretStore({
      isEncryptionAvailable: () => false,
      encryptString: () => {
        throw new Error('unavailable')
      },
      decryptString: () => {
        throw new Error('unavailable')
      },
      describeProtectionGap: () => null
    })
    mkdirSync(join(homeState.dir, '.orca'), { recursive: true })
    writeFileSync(getOpenAiKeyPath(), saved)
    await saveOpenAiSpeechApiKey('sk-this-run')
    expect(await readOpenAiSpeechApiKey()).toBe('sk-this-run')
    expect(await getOpenAiSpeechApiKeyStatus()).toMatchObject({ sessionOnly: true, savedCopy })
    expect(existsSync(getOpenAiKeyPath())).toBe(savedCopy === 'kept')
    await clearOpenAiSpeechApiKey()
    expect(existsSync(getOpenAiKeyPath())).toBe(false)
    warnSpy.mockRestore()
  })

  it('does not put a migrated key back over what another process saved meanwhile', async () => {
    const newer = Buffer.from([0x00, 0x01, 0x41])
    setSecretStore({
      isEncryptionAvailable: () => true,
      encryptString: (plaintext) => {
        writeFileSync(getOpenAiKeyPath(), newer)
        return Buffer.concat([Buffer.from([0x00, 0x01]), Buffer.from(plaintext)])
      },
      decryptString: (ciphertext) => {
        if (ciphertext[0] !== 0x00) {
          throw new Error('not sealed')
        }
        return ciphertext.subarray(2).toString('utf8')
      },
      describeProtectionGap: () => null
    })
    mkdirSync(join(homeState.dir, '.orca'), { recursive: true })
    writeFileSync(getOpenAiKeyPath(), 'sk-legacy')
    expect(await readOpenAiSpeechApiKey()).toBe('A')
    expect(readFileSync(getOpenAiKeyPath()).equals(newer)).toBe(true)
  })

  it('keeps the key and says so when its file cannot be reached to delete it', async () => {
    const path = getOpenAiKeyPath()
    mkdirSync(join(homeState.dir, '.orca'))
    writeFileSync(path, 'sk-speech-kept')
    // The file behind a lost share: every look at it fails, and it is still there.
    const away = `${homeState.dir}-away`
    renameSync(homeState.dir, away)
    try {
      await expect(clearOpenAiSpeechApiKey()).rejects.toThrow()
      await expect(hasOpenAiSpeechApiKey()).rejects.toThrow()
      await expect(getOpenAiSpeechApiKeyStatus()).rejects.toThrow()
    } finally {
      renameSync(away, homeState.dir)
    }
    expect(await hasOpenAiSpeechApiKey()).toBe(true)
    await clearOpenAiSpeechApiKey()
    expect(existsSync(path)).toBe(false)
  })
})
