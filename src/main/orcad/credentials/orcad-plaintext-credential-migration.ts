// Seal legacy integration credentials after key loading; gh/glab own their tokens separately.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { SecretStore } from '../../../shared/secure-storage/secret-store'
import { classifyUnenvelopedCredential } from '../../../shared/secure-storage/secret-at-rest-protection'
import {
  hardenExistingSecureFile,
  writeSecureFile
} from '../../../shared/secure-storage/secure-file'
import { withFileTransactionLock } from '../../filesystem/file-transaction-lock'
import { credentialFileExists } from '../../credentials/credential-file-io'
import { writeCredentialFileAtomic } from '../../credentials/integration-credential-file'
import { getOpenAiKeyPath } from '../../speech/openai-api-key-store'
import { openCodeGoApiKeyEnvelopeFile } from '../../opencode/accounts/opencode-go-api-key-store'
import { wikiModelEnvelopeFile } from '../../git-sources/wiki-search/wiki-model-store'
import { openAiCompatibleSpeechProviderEnvelopeFile } from '../../speech/openai-compatible-speech-provider-store'

type PlaintextCredentialTarget = {
  path: string
  envelopePrefix?: string
  /** Legacy files can contain bare credentials without an envelope. */
  raw?: boolean
}

type PlaintextCredentialMigrationResult = { sealed: number; failed: number }

/** Keep credentials outside disposable ORCA_USER_DATA roots. */
export function orcadCredentialRoot(): string {
  return join(homedir(), '.orca')
}

function listPlaintextCredentialTargets(): PlaintextCredentialTarget[] {
  return [
    { path: getOpenAiKeyPath(), raw: true },
    openCodeGoApiKeyEnvelopeFile(),
    openAiCompatibleSpeechProviderEnvelopeFile(),
    wikiModelEnvelopeFile()
  ]
}

async function sealTarget(store: SecretStore, target: PlaintextCredentialTarget): Promise<boolean> {
  // The lock the desktop app saves these files under, so neither replaces the other's change.
  return withFileTransactionLock(target.path, async () => {
    const original = readFileSync(target.path)
    // Restrict permissions even when sealing fails.
    hardenExistingSecureFile(target.path)
    const unchanged = (): boolean => readFileSync(target.path).equals(original)
    const text = original.toString('utf8')
    if (target.envelopePrefix && text.startsWith(target.envelopePrefix)) {
      const plaintextTag = `${target.envelopePrefix}plaintext:`
      if (!text.startsWith(plaintextTag)) {
        return false
      }
      const value = Buffer.from(text.slice(plaintextTag.length), 'base64').toString('utf8')
      if (!value) {
        return false
      }
      const sealed = store.encryptString(value)
      if (store.decryptString(sealed) !== value) {
        throw new Error('sealed value did not read back')
      }
      const envelope = `${target.envelopePrefix}encrypted:${sealed.toString('base64')}`
      return writeSecureFile(target.path, envelope, { durable: true, shouldPublish: unchanged })
    }
    // Old speech JSON may already wrap a sealed key.
    if (
      !target.raw ||
      original.length === 0 ||
      classifyUnenvelopedCredential(original) !== 'plaintext' ||
      (target.path === getOpenAiKeyPath() && text.trimStart().startsWith('{'))
    ) {
      return false
    }
    const sealed = store.encryptString(text)
    if (store.decryptString(sealed) !== text) {
      throw new Error('sealed value did not read back')
    }
    // Preserve concurrent desktop saves to the shared credential directory.
    const published = await writeCredentialFileAtomic(target.path, sealed, unchanged)
    if (published) {
      hardenExistingSecureFile(target.path)
    }
    return published
  })
}

/** Never log credential contents or replace bytes when sealing fails. */
export async function migratePlaintextCredentials(
  store: SecretStore,
  targets: readonly PlaintextCredentialTarget[] = listPlaintextCredentialTargets(),
  log: (message: string) => void = (message) => console.warn(message)
): Promise<PlaintextCredentialMigrationResult> {
  const result: PlaintextCredentialMigrationResult = { sealed: 0, failed: 0 }
  for (const target of targets) {
    try {
      if (!(await credentialFileExists(target.path))) {
        continue
      }
      if (await sealTarget(store, target)) {
        result.sealed += 1
      }
    } catch (error) {
      result.failed += 1
      log(
        `[secrets] could not seal ${target.path}; left unchanged: ${
          error instanceof Error ? error.message : String(error)
        }`
      )
    }
  }
  if (result.sealed > 0) {
    log(
      `[secrets] sealed ${result.sealed} credential file(s) that an older server stored in plaintext`
    )
  }
  return result
}
