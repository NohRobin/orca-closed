import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { sqliteDatabaseAbsent } from './foreign-sqlite-presence'

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
  'distinguishes a missing credential database from a WAL or a denied directory',
  async () => {
    const home = await mkdtemp(join(tmpdir(), 'orca-sqlite-permissions-'))
    const db = join(home, 'credentials.db')
    try {
      expect(await sqliteDatabaseAbsent(db)).toBe(true)
      await writeFile(`${db}-wal`, '')
      expect(await sqliteDatabaseAbsent(db)).toBe(false)
      await rm(`${db}-wal`)
      await chmod(home, 0)
      expect(await sqliteDatabaseAbsent(db)).toBe(false)
    } finally {
      await chmod(home, 0o700)
      await rm(home, { recursive: true, force: true })
    }
  }
)
