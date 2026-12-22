import { createServer } from 'node:http'
import { once } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { setGiteaApiBaseUrlResolver } from '../../main/gitea/auth-config'
import { runGiteaRequest } from '../../main/gitea/commands'
import {
  GiteaParams,
  type GiteaRequest
} from '../../shared/rpc-contract/source-control/gitea-params'
import { normalizeCommandPositionals, parseArgs, validateCommandAndFlags } from '../arguments/args'
import { GITEA_COMMAND_SPECS as specs } from '../specs/gitea'
import { parseGiteaRequest } from './gitea'

afterEach(() => {
  setGiteaApiBaseUrlResolver(null)
  vi.unstubAllEnvs()
})

async function parse(...args: string[]) {
  const parsed = normalizeCommandPositionals(
    specs,
    parseArgs(
      ['gitea', ...args],
      specs.map((spec) => spec.path),
      specs
    )
  )
  validateCommandAndFlags(specs, parsed)
  const operation = parsed.commandPath.slice(1).join(' ') as GiteaRequest['operation']
  return parseGiteaRequest(operation, { flags: parsed.flags, cwd: process.cwd() })
}

it('refuses ambiguous writes and paths that escape the configured repository', async () => {
  await expect(
    parse('pr', 'comment', '42', '--repo', 'org/app', '--body', 'text', '--body-file', '-')
  ).rejects.toThrow('either')
  await expect(
    parse('issue', 'comment', '42', '--repo', 'org/app', '--body', '   ')
  ).rejects.toThrow('blank')
  for (const repo of ['../app', 'org/..', 'org/%2e%2e', 'server/org/app']) {
    expect(GiteaParams.safeParse({ operation: 'pr list', repo }).success).toBe(false)
  }
})

it('preserves Gitea paths, filters, auth and write bodies across CLI parsing and HTTP', async () => {
  const requests: unknown[] = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) {
      body += chunk
    }
    requests.push([req.method, req.url, req.headers.authorization, body ? JSON.parse(body) : null])
    res.setHeader('Content-Type', 'application/json')
    res.end(
      JSON.stringify(
        req.url?.endsWith('/pulls/42')
          ? { head: { sha: 'abcdef1234' } }
          : { state: 'pending', statuses: null }
      )
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const address = server.address()
    if (!address || typeof address === 'string') {
      throw new Error('Missing port')
    }
    vi.stubEnv('ORCA_GITEA_API_BASE_URL', undefined)
    vi.stubEnv('ORCA_GITEA_TOKEN', 'test-token')
    vi.stubEnv('NO_PROXY', '127.0.0.1')
    setGiteaApiBaseUrlResolver(() => `http://127.0.0.1:${address.port}/git/`)
    const run = async (...args: string[]) =>
      runGiteaRequest(await parse(...args, '--repo', 'org/app', '--json'))
    await run('issue', 'list', '--state', 'all', '--page', '2', '--limit', '5')
    await run('pr', 'list')
    await run('issue', 'view', '3')
    await run('pr', 'view', '42')
    await run(
      'pr',
      'create',
      '--head',
      'feat/a',
      '--base',
      'main',
      '--title',
      'A',
      '--body',
      'x\ny'
    )
    await run('pr', 'comment', '42', '--body', 'review')
    await run('issue', 'comment', '3', '--body', 'reply')
    await expect(run('pr', 'checks', '42')).resolves.toMatchObject({
      sha: 'abcdef1234',
      status: 'neutral'
    })
    await run('status', 'abcdef1234')
    const root = '/git/api/v1/repos/org/app'
    const token = 'token test-token'
    expect(requests).toEqual([
      ['GET', `${root}/issues?state=all&page=2&limit=5&type=issues`, token, null],
      ['GET', `${root}/pulls?state=open&page=1&limit=20`, token, null],
      ['GET', `${root}/issues/3`, token, null],
      ['GET', `${root}/pulls/42`, token, null],
      ['POST', `${root}/pulls`, token, { head: 'feat/a', base: 'main', title: 'A', body: 'x\ny' }],
      ['POST', `${root}/issues/42/comments`, token, { body: 'review' }],
      ['POST', `${root}/issues/3/comments`, token, { body: 'reply' }],
      ['GET', `${root}/pulls/42`, token, null],
      ['GET', `${root}/commits/abcdef1234/status`, token, null],
      ['GET', `${root}/commits/abcdef1234/status`, token, null]
    ])
  } finally {
    server.close()
    server.closeAllConnections()
  }
})
