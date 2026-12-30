// A throwaway home, a served repository and the real services over them.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import type { GitSourceItem, GitSourceView } from '../../shared/git-sources/git-sources'
import { setAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { initOrcaProfilePaths } from '../orca-profiles/profile-storage-paths'
import { LazyRuntimeSkillCommands } from '../runtime/integrations/skill/lazy-runtime-skill-commands'
import { startGitHttpTestServer, type GitHttpTestServer } from './git-http-test-server'
import {
  addGitSource,
  applyGitSourceItems,
  listGitSources,
  removeGitSource
} from './git-sources-service'

export const base = mkdtempSync(join(tmpdir(), 'orca-git-sources-'))
export const home = join(base, 'home')
export const userData = join(base, 'user-data')
export const work = join(base, 'work')
export const bare = join(base, 'served', 'team', 'agents.git')
export const shared = (name: string, file = 'SKILL.md'): string =>
  join(home, '.agents', 'skills', name, file)

export const agentServers = new Set<string>()
export const skillCommands = new LazyRuntimeSkillCommands({
  getRuntimeId: () => 'test-runtime',
  getUserDataPath: () => userData,
  isPackaged: () => false,
  getSettings: () => ({}),
  listRepos: () => [],
  listFolderWorkspaces: () => [],
  listResolvedWorktrees: async () => [],
  showManagedWorktree: async () => {
    throw new Error('unused')
  },
  skillTransactionRecovery: Promise.resolve()
})
export const runtime = { skills: skillCommands, agentMcpServerNames: async () => agentServers }

export let server: GitHttpTestServer

export const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: work, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

export function writeWork(path: string, text: string): void {
  mkdirSync(dirname(join(work, path)), { recursive: true })
  writeFileSync(join(work, path), text)
}

export const skillText = (name: string, body: string): string =>
  `---\nname: ${name}\ndescription: ${name} description\n---\n${body}\n`

export function publish(): void {
  git('add', '-A')
  git('commit', '--quiet', '--allow-empty', '-m', 'change')
  git('push', '--quiet', '--force', bare, 'HEAD:main')
}

export const add = (): Promise<GitSourceView> =>
  addGitSource(runtime, {
    url: `${server.url}/team/agents.git`,
    ref: '',
    parts: { skills: true, mcp: true, wiki: false }
  })

export const summary = ({ items }: GitSourceView): string[] =>
  items.map(({ name, change, reason }) => [name, change, reason].filter(Boolean).join(' '))

export const applyAll = (
  source: GitSourceView,
  items: readonly GitSourceItem[] = source.items.filter(({ change }) =>
    ['add', 'update', 'remove'].includes(change)
  )
): Promise<GitSourceView> =>
  applyGitSourceItems(
    runtime,
    source.id,
    items.map(({ kind, name, token }) => ({ kind, name, token }))
  )

export const outcomes = (source: GitSourceView): string[] =>
  (source.lastApply?.results ?? []).map(({ name, outcome, reason, detail }) =>
    [name, outcome, reason, detail].filter(Boolean).join(' ')
  )

export const publishWiki = (pages: Record<string, Buffer | string>): void => {
  const wikiWork = join(base, 'wiki-work')
  const wikiBare = join(base, 'served', 'team', 'agents.wiki.git')
  rmSync(wikiWork, { recursive: true, force: true })
  mkdirSync(wikiWork)
  rmSync(wikiBare, { recursive: true, force: true })
  const inWiki = (...args: string[]) =>
    execFileSync('git', args, { cwd: wikiWork, stdio: ['ignore', 'pipe', 'pipe'] })
  execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=master', wikiBare])
  // As Gitea does, so a download takes only the pages Orca asks for.
  execFileSync('git', ['-C', wikiBare, 'config', 'uploadpack.allowFilter', 'true'])
  inWiki('init', '--quiet')
  for (const [name, text] of Object.entries(pages)) {
    mkdirSync(dirname(join(wikiWork, name)), { recursive: true })
    writeFileSync(join(wikiWork, name), text)
  }
  inWiki('config', 'core.compression', '0')
  inWiki('add', '-A')
  inWiki('commit', '--quiet', '-m', 'pages')
  inWiki('push', '--quiet', '--force', wikiBare, 'HEAD:master')
}

export function setUpGitSourcesHome(): void {
  beforeAll(async () => {
    setAppEnvironment({
      getPath: () => userData,
      getAppPath: () => userData,
      getVersion: () => '0.0.0',
      isPackaged: () => false,
      onWillQuit: () => {},
      exit: () => {},
      getAppMetrics: () => []
    })
    initOrcaProfilePaths()
    for (const [name, value] of Object.entries({
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: join(home, '.config'),
      // The computer's own credential helper must neither answer nor keep the test's login.
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.invalid'
    })) {
      vi.stubEnv(name, value)
    }
    vi.stubEnv('CLAUDE_CONFIG_DIR', undefined)
    server = await startGitHttpTestServer(join(base, 'served'))
  })

  afterAll(async () => {
    await server.close()
    vi.unstubAllEnvs()
    rmSync(base, { recursive: true, force: true })
  })

  beforeEach(() => {
    for (const folder of [home, userData, work, join(base, 'served')]) {
      rmSync(folder, { recursive: true, force: true })
    }
    mkdirSync(home, { recursive: true })
    mkdirSync(work, { recursive: true })
    mkdirSync(bare, { recursive: true })
    execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', bare])
    git('init', '--quiet', '--initial-branch=main')
    writeWork('README.md', 'team')
    writeWork('skills/review/SKILL.md', skillText('review', 'one'))
    writeWork('skills/review/scripts/run.sh', '#!/bin/sh\necho one\n')
    writeWork('skills/notes/SKILL.md', skillText('notes', 'one'))
    publish()
  })

  afterEach(async () => {
    server.credential = null
    server.redirect = null
    server.hold = null
    for (const { id } of await listGitSources(runtime)) {
      await removeGitSource(runtime, id)
    }
  })
}
