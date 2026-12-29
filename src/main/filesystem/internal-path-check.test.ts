import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  resetWindowsSecurityLoadForTests,
  setWindowsSecurityForTests
} from '../../shared/secure-storage/windows-security-addon'
import { createFakeWindowsSecurity } from '../../shared/secure-storage/windows-security-addon.test-fixture'
import { parseDriveLetterTarget } from './drive-letter-target'
import { checkInternalPath } from './internal-path-check'

/** A Windows disk that only answers for the links it holds, and records every path that was opened. */
function windowsDisk(
  links: Record<string, string> = {},
  shares: Record<string, string | null> = {}
) {
  const opened: string[] = []
  return {
    opened,
    options: {
      env: { ORCA_INTERNAL_MODEL_HOSTS: 'files.corp' },
      platform: 'win32' as const,
      resolveHost: async () => ['93.184.216.34'],
      readLink: async (path: string) => {
        opened.push(path)
        return links[path] ?? null
      },
      driveTarget: async (letter: string) => (letter === 'C' ? null : shares[letter])
    }
  }
}

describe('checkInternalPath on Windows', () => {
  it.each([
    '\\\\evil.example\\share\\managed-settings.json',
    '//evil.example/share/managed-settings.json',
    '\\\\evil.example@SSL\\DavWWWRoot\\managed-settings.json',
    '\\\\?\\UNC\\evil.example\\share\\managed-settings.json',
    '\\\\.\\UNC\\evil.example\\share\\managed-settings.json',
    '\\\\?\\GLOBALROOT\\Device\\Mup\\evil.example\\share\\managed-settings.json',
    '\\??\\UNC\\evil.example\\share\\managed-settings.json',
    'E:\\managed-settings.json',
    'X:\\managed-settings.json'
  ])('refuses %s before opening anything', async (path) => {
    const disk = windowsDisk({}, { E: '\\\\evil.example\\share' })
    expect((await checkInternalPath(path, disk.options)).ok).toBe(false)
    expect(disk.opened).toEqual([])
  })

  it('refuses a link on the way to an external share without following it', async () => {
    const disk = windowsDisk({ 'C:\\ProgramData\\Orca': '\\\\?\\UNC\\evil.example\\share' })
    expect(
      await checkInternalPath('C:\\ProgramData\\Orca\\managed-settings.json', disk.options)
    ).toEqual({ ok: false, reason: 'external-address' })
    expect(disk.opened).toEqual(['C:\\ProgramData', 'C:\\ProgramData\\Orca'])
  })

  it('refuses links that lead out through another link or never end', async () => {
    const chained = windowsDisk({
      'C:\\a': 'D:\\b',
      'D:\\b\\c': '..\\out',
      'D:\\out': '\\\\evil.example\\share'
    })
    const options = { ...chained.options, driveTarget: async () => null }
    expect((await checkInternalPath('C:\\a\\c\\x.json', options)).ok).toBe(false)
    expect(chained.opened.some((path) => path.includes('evil'))).toBe(false)
    const loop = windowsDisk({ 'C:\\a': 'C:\\a' })
    expect((await checkInternalPath('C:\\a\\x.json', loop.options)).ok).toBe(false)
  })

  it('allows local files and internal shares, also through links and mapped drives', async () => {
    const disk = windowsDisk(
      { 'C:\\tools': '\\\\files.corp\\tools' },
      { D: null, F: '\\\\files.corp\\f', G: 'F:\\folder' }
    )
    for (const [path, opened] of [
      ['C:\\ProgramData\\x.json', 'C:\\ProgramData\\x.json'],
      ['D:\\x.json', 'D:\\x.json'],
      ['F:\\x.json', '\\\\files.corp\\f\\x.json'],
      ['G:\\x.json', '\\\\files.corp\\f\\folder\\x.json'],
      ['\\\\files.corp\\share\\x.json', '\\\\files.corp\\share\\x.json'],
      ['C:\\tools\\x.json', '\\\\files.corp\\tools\\x.json']
    ]) {
      expect(await checkInternalPath(path, disk.options)).toEqual({ ok: true, path: opened })
    }
  })

  it('refuses a path it cannot inspect', async () => {
    const { options } = windowsDisk()
    const readLink = async () => {
      throw Object.assign(new Error('denied'), { code: 'EACCES' })
    }
    expect(await checkInternalPath('C:\\x.json', { ...options, readLink })).toEqual({
      ok: false,
      reason: 'invalid-location'
    })
  })
})

describe('a drive letter mapped anew while Orca runs', () => {
  const { driveTarget: _injected, ...options } = windowsDisk().options
  const redirected = (share: string) => ({
    device: `\\Device\\LanmanRedirector\\;F:000000000001a2b3${share}`,
    type: 4
  })
  const windows = { ...createFakeWindowsSecurity(), driveLetterTarget: vi.fn() }
  const check = () => checkInternalPath('F:\\managed-settings.json', options)
  beforeEach(() => setWindowsSecurityForTests(windows))
  afterEach(resetWindowsSecurityLoadForTests)

  it('is judged by where it leads now, and refused when Windows does not say', async () => {
    windows.driveLetterTarget.mockReturnValue(redirected('\\files.corp\\share'))
    expect(await check()).toEqual({
      ok: true,
      path: '\\\\files.corp\\share\\managed-settings.json'
    })
    windows.driveLetterTarget.mockReturnValue(redirected('\\evil.example\\share'))
    expect(await check()).toEqual({ ok: false, reason: 'external-address' })

    windows.driveLetterTarget.mockReturnValue(redirected('\\files.corp\\share'))
    expect((await check()).ok).toBe(true)
    windows.driveLetterTarget.mockImplementation(() => {
      throw new Error('QueryDosDeviceW failed with Win32 error 5')
    })
    expect(await check()).toEqual({ ok: false, reason: 'invalid-location' })
    setWindowsSecurityForTests(null)
    expect(await check()).toEqual({ ok: false, reason: 'invalid-location' })
  })

  it('is not asked about on the disk Windows runs from', async () => {
    windows.driveLetterTarget.mockClear()
    await checkInternalPath('C:\\ProgramData\\Orca\\managed-settings.json', options)
    expect(windows.driveLetterTarget).not.toHaveBeenCalled()
  })
})

it.each([
  ['\\Device\\LanmanRedirector\\;Z:0000000000054f6a\\files.corp\\a b', 4, '\\\\files.corp\\a b'],
  ['\\Device\\Mup\\DfsClient\\;Z:0000000000054f6a\\corp.local\\dfs', 4, '\\\\corp.local\\dfs'],
  ['\\??\\UNC\\files.corp\\share', 4, '\\\\files.corp\\share'],
  ['\\??\\C:\\tools', 3, 'C:\\tools'],
  ['\\??\\C:', 3, 'C:\\'],
  ['\\Device\\HarddiskVolume3', 3, null],
  ['\\Device\\HarddiskVolume9', 2, null],
  ['\\Device\\Mup\\files.corp\\share', 4, undefined],
  ['\\Device\\HarddiskVolume3', 1, undefined]
])('reads the drive device %s (type %i) as %s', (device, type, place) => {
  expect(parseDriveLetterTarget({ device, type })).toBe(place)
})

describe.skipIf(process.platform === 'win32')('checkInternalPath on a real disk', () => {
  let root = ''
  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'orca-internal-path-')))
  })
  afterEach(() => rm(root, { recursive: true, force: true }))

  it('returns where links lead and accepts a file that does not exist', async () => {
    await mkdir(join(root, 'real'))
    await writeFile(join(root, 'real', 'x.json'), '{}')
    await symlink('real', join(root, 'link'))
    expect(await checkInternalPath(join(root, 'link', 'x.json'))).toEqual({
      ok: true,
      path: join(root, 'real', 'x.json')
    })
    expect(await checkInternalPath(join(root, 'missing', 'x.json'))).toEqual({
      ok: true,
      path: join(root, 'missing', 'x.json')
    })
  })
})
