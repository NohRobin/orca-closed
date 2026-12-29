import { readFile, rm } from 'node:fs/promises'
import type { SessionOnlyCredentialStatus } from '../../shared/secure-storage/session-only-credential'
import { withFileTransactionLock } from '../filesystem/file-transaction-lock'
import { credentialFileExists } from './credential-file-io'

type SessionOnlyCredential = {
  value: () => string | null
  /** Keeps `value` for this run only. An encrypted file stays for the next one; plaintext does not. */
  keep: (value: string) => Promise<void>
  forget: () => void
  status: () => SessionOnlyCredentialStatus
}

export function createSessionOnlyCredential(
  filePath: () => string,
  isPlaintext: (raw: Buffer) => boolean
): SessionOnlyCredential {
  let current: { value: string; savedCopy?: 'kept' | 'removed' } | null = null

  async function dropPlaintextFile(path: string): Promise<'kept' | 'removed' | undefined> {
    if (!(await credentialFileExists(path))) {
      return undefined
    }
    return withFileTransactionLock(path, async () => {
      if (!isPlaintext(await readFile(path))) {
        return 'kept'
      }
      await rm(path, { force: true })
      return 'removed'
    })
  }

  return {
    value: () => current?.value ?? null,
    keep: async (value) => {
      const savedCopy = (await dropPlaintextFile(filePath())) ?? current?.savedCopy
      current = { value, ...(savedCopy ? { savedCopy } : {}) }
    },
    forget: () => {
      current = null
    },
    status: () =>
      current
        ? { sessionOnly: true, ...(current.savedCopy ? { savedCopy: current.savedCopy } : {}) }
        : {}
  }
}

/** Deletes a credential file without interrupting another process that is replacing it. Returns only
 *  once the file is known to be gone. */
export async function removeCredentialFile(path: string): Promise<void> {
  if (!(await credentialFileExists(path))) {
    return
  }
  await withFileTransactionLock(path, () => rm(path, { force: true }))
  if (await credentialFileExists(path)) {
    throw new Error('The saved credential could not be deleted')
  }
}
