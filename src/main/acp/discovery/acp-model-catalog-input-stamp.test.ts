import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { acpLaunchSpecFor } from '../launch/acp-launch-registry'
import { acpModelCatalogInputStamp } from './acp-model-catalog-input-stamp'

describe('ACP model catalog stamp follows the files an agent lists models from', () => {
  let home: string

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'orca-acp-catalog-stamp-'))
  })

  afterEach(async () => {
    await rm(home, { recursive: true, force: true })
  })

  const names = ['opencode.json', 'opencode.jsonc']
  const cases = [
    {
      name: 'opencode',
      env: (): Record<string, string> => ({ HOME: home, USERPROFILE: home }),
      files: () => [
        ...['config.json', ...names].map((name) => join(home, '.config', 'opencode', name)),
        ...names.map((name) => join(home, '.opencode', name)),
        join(home, 'project', 'opencode.json'),
        join(home, 'project', '.opencode', 'opencode.jsonc')
      ]
    },
    {
      name: 'opencode with its config overrides',
      env: (): Record<string, string> => ({
        HOME: home,
        USERPROFILE: home,
        XDG_CONFIG_HOME: join(home, 'xdg'),
        OPENCODE_CONFIG_DIR: join(home, 'opencode-dir'),
        // Relative to the folder the listing runs in.
        OPENCODE_CONFIG: 'custom.json'
      }),
      files: () => [
        join(home, 'xdg', 'opencode', 'opencode.json'),
        join(home, 'opencode-dir', 'opencode.jsonc'),
        join(home, 'project', 'custom.json')
      ]
    }
  ]

  it.each(cases)('$name', async ({ env, files }) => {
    const spec = acpLaunchSpecFor('opencode')!
    const stamp = () =>
      acpModelCatalogInputStamp(spec, {
        command: join(home, 'missing-cli'),
        prefixArgs: [],
        env: env(),
        homePath: home,
        workspace: join(home, 'project')
      })
    for (const file of files()) {
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, 'first\n')
      const before = await stamp()
      await writeFile(file, 'second\n')
      expect(await stamp(), file).not.toBe(before)
      // An identical rewrite, as an agent's own startup may do, keeps the listing.
      const settled = await stamp()
      await writeFile(file, 'second\n')
      expect(await stamp(), file).toBe(settled)
    }
  })
})
