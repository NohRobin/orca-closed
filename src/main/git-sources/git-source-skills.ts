import { randomUUID } from 'node:crypto'
import { lstat, mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { GitSourceChange, GitSourceItemReason } from '../../shared/git-sources/git-sources'
import type {
  ManagedSkillInstall,
  SkillInstallResult
} from '../../shared/skills/installation/skill-install-contract'
import type { RuntimeSkillCommandSurface } from '../runtime/integrations/skill/runtime-skill-command-contract'
import { createSkillPackageArchive } from '../skills/package-archive/skill-package-creation'
import { reviewFolders } from './git-source-file-review'
import { plannedGitItem, type PlannedGitItem } from './git-source-item'
import { snapshotSkillFolder, type SnapshotSkill } from './git-source-snapshot'

export type GitSourceSkillRuntime = Pick<
  RuntimeSkillCommandSurface,
  | 'installTrustedSkillArchive'
  | 'removeSharedSkillInstallRequest'
  | 'listManagedSkillInstalls'
  | 'resolveSkillDiscoveryProviderRoots'
>

/** Claude Code reads its own folder; OpenCode reads `~/.agents/skills`, where the files live. */
const PROVIDERS = ['claude', 'opencode']

/** The receipt's owner, which tells a repository's skills from the user's and from each other's. */
const packageIdOf = (sourceId: string): string => `git-${sourceId}`

const sharedSkillsRoot = (): string => join(homedir(), '.agents', 'skills')

export type SkillsOnHost = { installs: ManagedSkillInstall[]; roots: string[] }

export async function readSkillsOnHost(runtime: GitSourceSkillRuntime): Promise<SkillsOnHost> {
  const [installs, providerRoots] = await Promise.all([
    runtime.listManagedSkillInstalls(),
    runtime.resolveSkillDiscoveryProviderRoots({ kind: 'native-host' })
  ])
  return {
    installs: installs.filter(
      ({ destination }) => destination.scope === 'global' && !destination.executionTarget
    ),
    roots: [
      sharedSkillsRoot(),
      providerRoots.claude ?? join(homedir(), '.claude', 'skills'),
      join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode', 'skills')
    ]
  }
}

export async function skillNameTaken(
  name: string,
  { installs, roots }: SkillsOnHost
): Promise<boolean> {
  if (installs.some((install) => install.name === name && install.state !== 'missing')) {
    return true
  }
  const found = await Promise.all(
    roots.map((root) =>
      lstat(join(root, name)).then(
        () => true,
        // Only a missing file is free: an unreadable one may be the user's.
        (error: NodeJS.ErrnoException) => error.code !== 'ENOENT' && error.code !== 'ENOTDIR'
      )
    )
  )
  return found.includes(true)
}

function outcomeOf(result: SkillInstallResult): Awaited<ReturnType<PlannedGitItem['apply']>> {
  const detail = result.failure?.code ?? result.errorCategory
  switch (result.status) {
    case 'installed':
      return { outcome: 'added' }
    case 'updated':
    case 'unchanged':
      return { outcome: 'updated' }
    case 'removed':
      return { outcome: 'removed' }
    case 'conflict':
      return {
        outcome: 'skipped',
        reason: result.conflict?.kind === 'modified' ? 'edited' : 'name-taken'
      }
    case 'partial':
      return {
        outcome: 'failed',
        reason: 'partial',
        detail: result.placements.find(({ status }) => status === 'failed')?.failure?.code ?? detail
      }
    case 'failed':
    case 'cancelled':
      return { outcome: 'failed', ...(detail ? { detail } : {}) }
  }
}

export async function installSkillFolder(
  runtime: GitSourceSkillRuntime,
  folder: string,
  owner: { packageId: string; digest: string }
): Promise<SkillInstallResult> {
  const work = await mkdtemp(join(tmpdir(), 'orca-git-skill-'))
  try {
    const versionId = owner.digest.slice(0, 32)
    const { archivePath, archiveSha256, compressedBytes, manifest } =
      await createSkillPackageArchive({
        sourceDirectory: folder,
        archivePath: join(work, 'skill.tar.gz'),
        packageId: owner.packageId,
        versionId
      })
    if (manifest.packageDigest !== owner.digest) {
      throw new Error('skill-package-changed-during-read')
    }
    return await runtime.installTrustedSkillArchive({
      operationId: randomUUID(),
      package: {
        packageId: owner.packageId,
        versionId,
        packageDigest: manifest.packageDigest,
        archiveSha256,
        compressedBytes
      },
      ingress: { kind: 'local-file', path: archivePath },
      destination: { scope: 'global' },
      providers: PROVIDERS,
      conflictResolution: 'replace-unmodified'
    })
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined)
  }
}

export const removeInstalledSkill = (
  runtime: GitSourceSkillRuntime,
  name: string
): Promise<SkillInstallResult> =>
  runtime.removeSharedSkillInstallRequest({
    operationId: randomUUID(),
    name,
    destination: { scope: 'global' },
    conflictResolution: 'cancel'
  })

type SkillStanding = { change: GitSourceChange; reason?: GitSourceItemReason }

function installedStanding(
  install: ManagedSkillInstall,
  skill: SnapshotSkill | undefined
): SkillStanding {
  if (skill && 'reason' in skill) {
    return { change: 'invalid', reason: skill.reason }
  }
  if (install.state === 'modified') {
    return { change: 'skipped', reason: skill ? 'edited' : 'edited-and-removed' }
  }
  if (!skill) {
    return { change: 'remove' }
  }
  if (install.state === 'missing') {
    return { change: 'add' }
  }
  return { change: install.packageDigest === skill.digest ? 'current' : 'update' }
}

async function newStanding(skill: SnapshotSkill, onHost: SkillsOnHost): Promise<SkillStanding> {
  if ('reason' in skill) {
    return { change: 'invalid', reason: skill.reason }
  }
  return (await skillNameTaken(skill.name, onHost))
    ? { change: 'skipped', reason: 'name-taken' }
    : { change: 'add' }
}

/** Every skill of the repository or installed from it, against what this computer has. */
export async function planGitSourceSkills(
  runtime: GitSourceSkillRuntime,
  sourceId: string,
  snapshot: { folder: string; skills: readonly SnapshotSkill[] },
  onHost: SkillsOnHost
): Promise<PlannedGitItem[]> {
  const packageId = packageIdOf(sourceId)
  const installed = new Map(
    onHost.installs
      .filter((install) => install.packageId === packageId)
      .map((install) => [install.name, install])
  )
  const offered = new Map(snapshot.skills.map((skill) => [skill.name, skill]))
  const names = [...new Set([...offered.keys(), ...installed.keys()])].sort()
  return Promise.all(
    names.map(async (name) => {
      const skill = offered.get(name)
      const install = installed.get(name)
      const standing = install
        ? installedStanding(install, skill)
        : await newStanding(skill!, onHost)
      const digest = skill && 'digest' in skill ? skill.digest : null
      const present = install && install.state !== 'missing'
      const folder = snapshotSkillFolder(snapshot.folder, name)
      return plannedGitItem(
        {
          kind: 'skill',
          name,
          ...standing,
          detail: skill && 'description' in skill ? skill.description : '',
          current: install ? `${install.state}:${install.packageDigest}` : null,
          incoming: digest
        },
        {
          review: () =>
            reviewFolders(present ? join(sharedSkillsRoot(), name) : null, digest ? folder : null),
          apply: async () =>
            outcomeOf(
              digest
                ? await installSkillFolder(runtime, folder, { packageId, digest })
                : await removeInstalledSkill(runtime, name)
            )
        }
      )
    })
  )
}

/** Uninstalls what this repository installed, except what the user edited since. */
export async function removeGitSourceSkills(
  runtime: GitSourceSkillRuntime,
  sourceId: string
): Promise<void> {
  const { installs } = await readSkillsOnHost(runtime)
  for (const install of installs) {
    if (install.packageId === packageIdOf(sourceId) && install.state !== 'modified') {
      await removeInstalledSkill(runtime, install.name)
    }
  }
}
