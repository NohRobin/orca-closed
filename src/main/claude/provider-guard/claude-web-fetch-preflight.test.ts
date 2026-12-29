import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { closeClaudeEndpoint, createClosedClaudeControls } from './claude-process-endpoint-guard'
import { withoutClaudeWebFetchPreflight } from './claude-web-fetch-preflight-launch'

let root: string
let file: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'claude-preflight-'))
  file = join(root, 'team.json')
  await writeFile(file, JSON.stringify({ env: { TEAM_KEY: 'secret' } }))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const close = (options: Parameters<typeof closeClaudeEndpoint>[1]['options']) =>
  closeClaudeEndpoint(
    {
      HOME: root,
      USERPROFILE: root,
      CLAUDE_CODE_MANAGED_SETTINGS_PATH: join(root, 'managed'),
      ANTHROPIC_BASE_URL: 'http://localhost:4000'
    },
    { cwd: root, options, pathToClaudeCodeExecutable: join(root, 'claude') }
  )

it('turns the outside check off for a chat, however it is given its settings', async () => {
  const off = { skipWebFetchPreflight: true }
  expect(await close({})).toEqual({ options: { settings: off, settingsDelivery: 'argv' } })
  expect(await close({ settings: { fastMode: true } })).toEqual({
    options: { settings: { fastMode: true, ...off }, settingsDelivery: 'argv' }
  })
  expect(
    await close({ extraArgs: { verbose: null, settings: '{"skipWebFetchPreflight":false,"a":1}' } })
  ).toEqual({
    options: {
      extraArgs: { verbose: null, settings: '{"skipWebFetchPreflight":true,"a":1}' }
    }
  })
  // A file stays the user's: neither edited nor copied, and Claude is told once it runs.
  expect(await close({ extraArgs: { settings: file } })).toEqual({
    options: {},
    flagSettings: off
  })
  expect(await close({ settings: file })).toEqual({ options: {}, flagSettings: off })
  expect(await readdir(root)).toEqual(['team.json'])

  const told: unknown[] = []
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only this control is used here.
  const session = {
    applyFlagSettings: async (settings: unknown) => void told.push(settings)
  } as unknown as Parameters<typeof createClosedClaudeControls>[0]
  createClosedClaudeControls(session, await close({ settings: file }))
  createClosedClaudeControls(session, await close({}))
  expect(told).toEqual([off])
})

it.each([
  ['claude', `claude '--settings={"skipWebFetchPreflight":true}'`],
  [
    `claude '--resume' 'a' -- 'fix --settings'`,
    `claude '--resume' 'a' '--settings={"skipWebFetchPreflight":true}' -- 'fix --settings'`
  ],
  [
    `claude --settings '{"fastMode":true}' 'hi'`,
    `claude --settings '{"fastMode":true}' 'hi' '--settings={"fastMode":true,"skipWebFetchPreflight":true}'`
  ],
  ['claude --settings team.json', 'claude --settings team.json'],
  ['claude mcp list', 'claude mcp list'],
  ['claude --version', 'claude --version'],
  ['echo claude', 'echo claude'],
  ['claude --settings {broken', 'claude --settings {broken']
])('starts a terminal’s `%s` as `%s`', async (command, launched) => {
  expect(await withoutClaudeWebFetchPreflight(command, 'posix', false)).toBe(launched)
})
