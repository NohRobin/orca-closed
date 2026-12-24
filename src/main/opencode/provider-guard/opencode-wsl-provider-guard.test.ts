import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { parseWslGuestConfig } from '../../wsl/execution/wsl-guest-config-read'
import { WSL_OPENCODE_CONFIG_SCRIPT } from './opencode-wsl-provider-guard'

it.skipIf(process.platform === 'win32')(
  'reads guest config from lowest to highest precedence, spaces and all',
  async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'opencode wsl ')))
    try {
      const home = join(root, 'home')
      const project = join(root, 'my project')
      const files = [
        [join(home, '.config', 'opencode'), 'opencode.json'],
        [root, 'extra.json'],
        [home, '.opencode/opencode.jsonc'],
        [root, 'opencode.json'],
        [project, 'opencode.json'],
        [project, '.opencode/opencode.json']
      ].map(([folder, name]) => join(folder!, name!))
      for (const [index, file] of files.entries()) {
        await mkdir(join(file, '..'), { recursive: true })
        await writeFile(file, `{"order":${index}}\n// 한글`)
      }
      const { stdout } = await promisify(execFile)('/bin/sh', ['-c', WSL_OPENCODE_CONFIG_SCRIPT], {
        cwd: project,
        env: {
          PATH: '/usr/bin:/bin',
          HOME: home,
          OPENCODE_CONFIG: files[1],
          LINES: 'a\nb=c'
        }
      })
      const parsed = parseWslGuestConfig(`profile noise\n${stdout}`)
      expect(parsed.files.map(({ path }) => path)).toEqual(files)
      expect(parsed.files[4]!.text).toBe('{"order":4}\n// 한글')
      expect(parsed.env.LINES).toBe('a\nb=c')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }
)
