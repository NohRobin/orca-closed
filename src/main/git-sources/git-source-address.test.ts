import { afterEach, expect, it, vi } from 'vitest'
import {
  parseDocsFolder,
  parseGitSourceAddress,
  resolveInternalGitAddress
} from './git-source-address'

afterEach(() => vi.unstubAllEnvs())

it.each([
  ['http://git.example.internal:3000/gitea/팀/저장소', '팀/저장소'],
  ['https://git.example.internal/team/agents.git', 'team/agents'],
  ['ssh://git@git.example.internal:2222/team/agents.git', 'team/agents'],
  ['git@git.example.internal:team/agents.git', 'team/agents']
])('accepts %s', (url, name) => {
  expect(parseGitSourceAddress(url, '')).toMatchObject({ name })
})

it.each([
  ['https://user:token@git.example.internal/team/agents', 'url-credentials'],
  ['http://token@git.example.internal/team/agents', 'url-credentials'],
  ['ssh://git:pw@git.example.internal/team/agents', 'url-credentials'],
  ['file:///srv/agents.git', 'url-invalid'],
  ['ext::sh -c touch% /tmp/x', 'url-invalid'],
  ['team/agents', 'url-invalid'],
  ['http://git.example.internal/', 'url-invalid'],
  ['ssh://-oProxyCommand=x/team/agents', 'url-invalid'],
  ['http://git.example.internal/team/agents?token=x', 'url-invalid']
])('refuses %s', (url, code) => {
  expect(() => parseGitSourceAddress(url, '')).toThrow(expect.objectContaining({ code }))
})

it('accepts only hosts inside the company network', async () => {
  const publicHost = async (): Promise<string[]> => ['203.0.113.7']
  const privateHost = async (): Promise<string[]> => ['10.1.2.3']
  const url = 'http://git.example.com:3000/team/agents'
  await expect(resolveInternalGitAddress(url, publicHost)).rejects.toMatchObject({
    code: 'external-address',
    message: 'git.example.com:3000'
  })
  await expect(resolveInternalGitAddress(url, privateHost)).resolves.toBe(url)
  vi.stubEnv('ORCA_INTERNAL_MODEL_HOSTS', 'git.example.com')
  await expect(resolveInternalGitAddress(url, publicHost)).resolves.toBe(url)
})

it('checks where the user’s Git settings send the address', async () => {
  vi.stubEnv('GIT_CONFIG_COUNT', '1')
  vi.stubEnv('GIT_CONFIG_KEY_0', 'url.http://203.0.113.7/.insteadOf')
  vi.stubEnv('GIT_CONFIG_VALUE_0', 'http://git.example.internal/')
  await expect(
    resolveInternalGitAddress('http://git.example.internal/team/agents')
  ).rejects.toMatchObject({ code: 'external-address' })
})

it('reads a folder typed the Windows way, still inside the repository', () => {
  expect(parseDocsFolder('.\\docs\\guide\\')).toBe('docs/guide')
  expect(() => parseDocsFolder('docs\\..\\..\\x')).toThrow(
    expect.objectContaining({ code: 'docs-missing' })
  )
})
