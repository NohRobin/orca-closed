import { expect, it } from 'vitest'
import { readMcpDefinitions } from './git-source-mcp-definitions'

const read = async (server: unknown, name = 'tool'): Promise<unknown> => {
  const servers = await readMcpDefinitions(
    Buffer.from(JSON.stringify({ mcpServers: { [name]: server } }))
  )
  const [only] = servers!
  return only && 'reason' in only ? only.reason : only?.definition
}

it('keeps environment references as they are written', async () => {
  expect(
    await read({
      type: 'http',
      url: 'http://tools.example.internal/mcp',
      headers: { Authorization: 'Bearer ${TOOLS_TOKEN}', 'X-Team': 'dev' }
    })
  ).toEqual({
    url: 'http://tools.example.internal/mcp',
    headers: { Authorization: 'Bearer ${TOOLS_TOKEN}', 'X-Team': 'dev' }
  })
  expect(
    await read({
      command: 'node',
      args: ['x.js'],
      env: { DB_PASSWORD: '${DB_PASSWORD}', MAX_TOKENS: '9', BYPASS: 'on' }
    })
  ).toEqual({
    command: 'node',
    args: ['x.js'],
    env: { DB_PASSWORD: '${DB_PASSWORD}', MAX_TOKENS: '9', BYPASS: 'on' }
  })
})

it.each([
  [{ command: 'x', env: { API_KEY: 'abc123' } }, 'literal-secret'],
  [{ command: 'x', env: { VALUE: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789' } }, 'literal-secret'],
  [{ command: 'x', env: { DB_PASS: 'abc123' } }, 'literal-secret'],
  [{ command: 'x', env: { DATABASE_URL: 'postgres://u:pw@db.internal/x' } }, 'literal-secret'],
  [{ command: 'x', args: ['postgres://u:pw@db.internal/x'] }, 'literal-secret'],
  [{ command: 'x', args: ['--token=abc123'] }, 'literal-secret'],
  [{ command: 'x', args: ['--api-key', 'abc123'] }, 'literal-secret'],
  [{ url: 'http://a.internal/mcp', headers: { Authorization: 'Bearer abc' } }, 'literal-secret'],
  [{ url: 'http://a.internal/mcp?access_token=abc' }, 'literal-secret'],
  [{ command: 'x', args: ['${HOME}/x'] }, 'misplaced-variable'],
  [{ url: 'http://${HOST}/mcp' }, 'misplaced-variable'],
  [{ command: 'x', env: { A: '${A:-default}' } }, 'misplaced-variable'],
  [{ url: 'http://203.0.113.9/mcp' }, 'external-address'],
  [{ url: 'http://user:pw@a.internal/mcp' }, 'bad-definition'],
  [{ url: 'http://a.internal/sse', type: 'sse' }, 'bad-definition'],
  [{ command: 'x', cwd: '/tmp' }, 'bad-definition'],
  [{ command: 'orca', args: ['mcp', 'exec', 'id'] }, 'bad-definition'],
  ['x', 'bad-definition']
])('refuses %j', async (server, reason) => {
  expect(await read(server)).toBe(reason)
})

it('tells an unreadable file from one without servers', async () => {
  expect(await readMcpDefinitions(Buffer.from('{ broken'))).toBeNull()
  expect(await readMcpDefinitions(Buffer.from('{}'))).toBeNull()
  expect(await readMcpDefinitions(Buffer.from('\uFEFF{"mcpServers":{}}\r\n'))).toEqual([])
})
