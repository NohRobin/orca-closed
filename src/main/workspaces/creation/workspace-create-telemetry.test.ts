import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import { workspaceCreatedSchema } from '../../../shared/telemetry/schemas/telemetry-app-event-schemas'
import { multiRepoProjectChangedSchema } from '../../../shared/telemetry/schemas/telemetry-repository-event-schemas'
import type { TaskFolderMemberCheckout } from '../../../shared/project/task-folder/task-folder-types'
import type { Store } from '../../persistence/loading-store/store'
import { validate } from '../../telemetry/validator'

type CapturedMessage = {
  distinctId: string
  event: string
  properties: Record<string, unknown>
}

const fakeInstances: FakePostHog[] = []

class FakePostHog {
  optedOut = false
  captured: CapturedMessage[] = []

  constructor() {
    fakeInstances.push(this)
  }

  optOut(): Promise<void> {
    this.optedOut = true
    return Promise.resolve()
  }

  optIn(): Promise<void> {
    this.optedOut = false
    return Promise.resolve()
  }

  capture(message: CapturedMessage): void {
    this.captured.push(message)
  }

  on(): () => void {
    return () => {}
  }

  flush(): Promise<void> {
    return Promise.resolve()
  }

  shutdown(): Promise<void> {
    return Promise.resolve()
  }
}

vi.mock('posthog-node', () => ({
  PostHog: FakePostHog
}))

vi.mock('../../../shared/app-lifecycle/app-environment', () => ({
  getAppEnvironment: () => ({ getVersion: () => '1.5.0', isPackaged: () => false }),
  hasAppEnvironment: () => true
}))

vi.mock('../../network/http-client', () => ({
  getMainHttpClient: () => ({ fetch: vi.fn() })
}))

vi.mock('electron', () => ({ app: { isPackaged: false } }))

vi.mock('../../git/worktrees/creation/create-event-repo-probe', () => ({
  probeCreateEventRepoFacts: vi.fn(async () => undefined)
}))

const CLEAR_ENV_VARS = [
  'ORCA_TELEMETRY_DISABLED',
  'DO_NOT_TRACK',
  'CI',
  'GITHUB_ACTIONS',
  'GITLAB_CI',
  'CIRCLECI',
  'TRAVIS',
  'BUILDKITE',
  'JENKINS_URL',
  'TEAMCITY_VERSION'
] as const

function makeStore(optedIn: boolean): Store {
  const settings: GlobalSettings = {
    ...getDefaultSettings('/home'),
    telemetry: {
      optedIn,
      installId: '11111111-1111-4111-8111-111111111111',
      existedBeforeTelemetryRelease: false
    }
  }
  const stub = {
    getSettings: () => settings,
    updateSettings: vi.fn(),
    getRepos: () => [{ id: 'repo-1' }, { id: 'repo-2' }]
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub implements only the Store methods read by initTelemetry, track, and cohort-classifier.
  return stub as unknown as Store
}

function makeMembers(count: number): TaskFolderMemberCheckout[] {
  return Array.from({ length: count }, (_, idx) => ({
    memberId: `member-${idx}`,
    displayName: `repo-${idx}`,
    kind: idx === 0 ? 'folder' : 'git',
    sourcePath: `/tmp/repo-${idx}`,
    checkoutPath: `/tmp/wt/repo-${idx}`,
    relativePath: `repo-${idx}`
  }))
}

describe('workspace_created and multi_repo_project_changed schemas', () => {
  it('accepts Task Folder buckets and rejects unknown keys or raw counts', () => {
    expect(
      workspaceCreatedSchema.safeParse({
        source: 'sidebar',
        from_existing_branch: false,
        task_folder_root: 'folder',
        task_folder_member_count_bucket: '2-3'
      }).success
    ).toBe(true)

    expect(
      workspaceCreatedSchema.safeParse({
        source: 'sidebar',
        from_existing_branch: false,
        task_folder_root: 'git',
        task_folder_member_count_bucket: 3
      }).success
    ).toBe(false)

    expect(
      workspaceCreatedSchema.safeParse({
        source: 'sidebar',
        from_existing_branch: false,
        path: '/Users/example/repo'
      }).success
    ).toBe(false)

    expect(
      validate('multi_repo_project_changed', {
        action: 'members_added',
        member_count_bucket: '2-3',
        added_count_bucket: '1',
        was_multi_repo: false
      }).ok
    ).toBe(true)

    expect(
      multiRepoProjectChangedSchema.safeParse({
        action: 'group_upgraded',
        member_count_bucket: 3,
        added_count_bucket: '2-3',
        was_multi_repo: false
      }).success
    ).toBe(false)

    expect(
      multiRepoProjectChangedSchema.safeParse({
        action: 'members_added',
        member_count_bucket: '2-3',
        added_count_bucket: '1',
        was_multi_repo: false,
        repoName: 'secret-repo'
      }).success
    ).toBe(false)
  })
})

describe('workspace creation and multi-repo updates keep telemetry disabled', () => {
  beforeEach(() => {
    vi.resetModules()
    fakeInstances.length = 0
    vi.stubGlobal('ORCA_BUILD_IDENTITY', 'stable')
    vi.stubGlobal('ORCA_POSTHOG_WRITE_KEY', 'phc_test_key')
    for (const envVar of CLEAR_ENV_VARS) {
      vi.stubEnv(envVar, '')
    }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  async function initClient(optedIn: boolean) {
    const client = await import('../../telemetry/client')
    let runStart: (() => void) | undefined
    client.initTelemetry(makeStore(optedIn), (cb) => {
      runStart = cb
      return () => {}
    })
    runStart?.()
    return client
  }

  it('does not send events for git, folder or runtime workspace creation with saved opt-in', async () => {
    const client = await initClient(true)
    const { beginWorkspaceCreateTelemetry, trackRuntimeWorkspaceCreate } =
      await import('./workspace-create-telemetry')

    const gitTaskFolder = beginWorkspaceCreateTelemetry({
      source: 'sidebar',
      entryPoint: 'app',
      repoPath: '/tmp/secret-git-root',
      fromExistingBranch: false,
      isFolder: false
    })
    gitTaskFolder.succeeded(undefined, { taskFolderMembers: makeMembers(4) })

    const folderTaskFolder = beginWorkspaceCreateTelemetry({
      source: 'sidebar',
      entryPoint: 'app',
      repoPath: '/tmp/secret-folder-root',
      fromExistingBranch: false,
      isFolder: true
    })
    folderTaskFolder.succeeded(undefined, { taskFolderMembers: makeMembers(2) })

    const normalGit = beginWorkspaceCreateTelemetry({
      source: 'sidebar',
      entryPoint: 'app',
      repoPath: '/tmp/secret-normal-git',
      fromExistingBranch: true,
      isFolder: false
    })
    normalGit.succeeded(undefined, { taskFolderMembers: undefined })

    await trackRuntimeWorkspaceCreate({}, async (events) => {
      events.begin('/tmp/secret-runtime-folder', { isFolder: true })
      return { worktree: { taskFolderMembers: makeMembers(3) } }
    })

    await client.shutdownTelemetry()
    expect(fakeInstances).toHaveLength(0)
  })

  it('does not send events for multi-repo member changes with saved opt-in', async () => {
    const client = await initClient(true)
    const { projectMemberCount, trackMultiRepoProjectChanged } =
      await import('../../telemetry/multi-repo-project-telemetry')

    expect(projectMemberCount(undefined)).toBe(0)
    expect(projectMemberCount({ sourceRepoIds: ['r1'] })).toBe(1)
    expect(projectMemberCount({ sourceRepoIds: [], members: [] })).toBe(0)
    expect(
      projectMemberCount({
        sourceRepoIds: ['r1'],
        members: [
          { id: 'm1', displayName: 'a', kind: 'git' },
          { id: 'm2', displayName: 'b', kind: 'git' }
        ]
      })
    ).toBe(2)

    // Edits, removals and single-member creation.
    trackMultiRepoProjectChanged('members_added', 2, 2)
    trackMultiRepoProjectChanged('members_added', 3, 2)
    trackMultiRepoProjectChanged('members_added', 0, 1)

    // Single-repo -> multi-repo via Settings, then adding another member, plus group upgrades.
    trackMultiRepoProjectChanged('members_added', 1, 2)
    trackMultiRepoProjectChanged('members_added', 2, 4)
    trackMultiRepoProjectChanged('group_upgraded', 0, 3)
    trackMultiRepoProjectChanged('group_upgraded', 3, 3)

    await client.shutdownTelemetry()
    expect(fakeInstances).toHaveLength(0)
  })

  it('respects telemetry opt-out and emits nothing for workspace_created or multi_repo_project_changed', async () => {
    const client = await initClient(false)
    const { beginWorkspaceCreateTelemetry } = await import('./workspace-create-telemetry')
    const { trackMultiRepoProjectChanged } =
      await import('../../telemetry/multi-repo-project-telemetry')

    const folderTaskFolder = beginWorkspaceCreateTelemetry({
      source: 'sidebar',
      entryPoint: 'app',
      repoPath: '/tmp/opted-out-folder',
      fromExistingBranch: false,
      isFolder: true
    })
    folderTaskFolder.succeeded(undefined, { taskFolderMembers: makeMembers(2) })
    trackMultiRepoProjectChanged('members_added', 1, 2)

    await client.shutdownTelemetry()
    expect(fakeInstances).toHaveLength(0)
  })
})
