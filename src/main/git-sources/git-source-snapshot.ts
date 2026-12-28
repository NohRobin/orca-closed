// What one download of a repository holds, checked item by item before anything reaches the disk.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { GitSourceItemReason, GitSourceParts } from '../../shared/git-sources/git-sources'
import { declaredSkillMetadata } from '../../shared/skills/discovery/skill-metadata'
import {
  rejectSkillPackagePathCollisions,
  validateSkillPackageName,
  validateSkillPackagePath
} from '../../shared/skills/packages/skill-package-manifest'
import {
  isOsMetadataSkillEntryName,
  observeSkillPackage,
  SKILL_PACKAGE_OBSERVATION_LIMITS as SKILL_LIMITS
} from '../skills/package-archive/skill-package-identity'
import { writeSkillStateFile } from '../skills/transaction-state/skill-install-provenance'
import { GitSourceError } from './git-source-error'
import { GIT_WIKI_SKILL_NAME } from './git-wiki-skill'
import { MCP_FILE, readMcpDefinitions, type SnapshotMcpServers } from './git-source-mcp-definitions'
import type { GitSourceBlob, GitSourceEntry, GitSourceFiles } from './git-source-files'

const SKILLS_FOLDER = 'skills'
const MAX_SKILLS = 200
const MAX_TOTAL_BYTES = 64 * 1024 * 1024
const MAX_MCP_FILE_BYTES = 256 * 1024

export type SnapshotSkill =
  | { name: string; description: string; digest: string }
  | { name: string; reason: GitSourceItemReason }

export type GitSourceSnapshot = { skills: SnapshotSkill[]; mcp: SnapshotMcpServers }

export const snapshotSkillFolder = (folder: string, name: string): string =>
  join(folder, SKILLS_FOLDER, name)

type SkillFile = { path: string; entry: GitSourceEntry }

function skillsByFolder(entries: readonly GitSourceEntry[]): Map<string, SkillFile[]> {
  const skills = new Map<string, SkillFile[]>()
  for (const entry of entries) {
    const [, name, ...rest] = entry.path.split('/')
    if (name && (rest.length > 0 || entry.kind === 'link')) {
      const path = rest.join('/')
      if (entry.kind === 'file' && isOsMetadataSkillEntryName(rest.at(-1)!)) {
        continue
      }
      skills.set(name, [...(skills.get(name) ?? []), { path, entry }])
    }
  }
  if (skills.size > MAX_SKILLS) {
    throw new GitSourceError('too-large')
  }
  return skills
}

/** Why a skill's files must not be written, judged from the tree alone. */
function treeProblem(name: string, files: readonly SkillFile[]): GitSourceItemReason | null {
  try {
    validateSkillPackageName(name)
  } catch {
    return 'bad-name'
  }
  // Orca's own wiki skill has this name, whether or not it's installed yet.
  if (name === GIT_WIKI_SKILL_NAME) {
    return 'name-taken'
  }
  if (files.some(({ entry }) => entry.kind === 'link')) {
    return 'link'
  }
  if (files.length > SKILL_LIMITS.maximumFiles) {
    return 'too-large'
  }
  try {
    files.forEach(({ path }) => validateSkillPackagePath(path))
    rejectSkillPackagePathCollisions(
      files.map(({ path }) => path),
      'skill-package'
    )
  } catch {
    return 'unsafe-path'
  }
  return files.some(({ path }) => path === 'SKILL.md') ? null : 'no-skill-file'
}

async function writeSkill(
  folder: string,
  name: string,
  files: readonly SkillFile[],
  blobs: ReadonlyMap<string, GitSourceBlob>
): Promise<SnapshotSkill> {
  const contents = files.map(({ path, entry }) => ({
    path,
    executable: entry.executable,
    bytes: blobs.get(entry.object)?.bytes ?? null
  }))
  const total = contents.reduce((sum, { bytes }) => sum + (bytes?.length ?? 0), 0)
  if (contents.some(({ bytes }) => !bytes) || total > SKILL_LIMITS.maximumTotalBytes) {
    return { name, reason: 'too-large' }
  }
  const markdown = contents.find(({ path }) => path === 'SKILL.md')!.bytes!.toString('utf8')
  const metadata = declaredSkillMetadata(markdown.replaceAll('\r\n', '\n'))
  if (!metadata) {
    return { name, reason: 'no-metadata' }
  }
  if (metadata.name !== name) {
    return { name, reason: 'name-mismatch' }
  }
  const root = snapshotSkillFolder(folder, name)
  for (const { path, executable, bytes } of contents) {
    const target = join(root, ...path.split('/'))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, bytes!, { flag: 'wx', mode: executable ? 0o755 : 0o644 })
  }
  const { observedDigest } = await observeSkillPackage(root)
  return { name, description: metadata.description, digest: observedDigest }
}

async function writeSkills(files: GitSourceFiles, folder: string): Promise<SnapshotSkill[]> {
  const skills = [...skillsByFolder(await files.list([SKILLS_FOLDER]))].sort(([left], [right]) =>
    left < right ? -1 : 1
  )
  const problems = new Map(skills.map(([name, entries]) => [name, treeProblem(name, entries)]))
  const blobs = await files.read(
    skills.flatMap(([name, entries]) =>
      problems.get(name) ? [] : entries.map(({ entry }) => entry)
    ),
    { maxFileBytes: SKILL_LIMITS.maximumSingleFileBytes, maxTotalBytes: MAX_TOTAL_BYTES }
  )
  const written: SnapshotSkill[] = []
  for (const [name, entries] of skills) {
    const reason = problems.get(name)
    written.push(reason ? { name, reason } : await writeSkill(folder, name, entries, blobs))
  }
  return written
}

async function readMcpServers(files: GitSourceFiles): Promise<SnapshotMcpServers> {
  const [entry] = await files.list([MCP_FILE])
  if (!entry) {
    return []
  }
  if (entry.kind === 'link') {
    return null
  }
  const limits = { maxFileBytes: MAX_MCP_FILE_BYTES, maxTotalBytes: MAX_MCP_FILE_BYTES }
  const bytes = (await files.read([entry], limits)).get(entry.object)?.bytes
  return bytes ? readMcpDefinitions(bytes) : null
}

export async function writeGitSourceSnapshot(
  files: GitSourceFiles,
  folder: string,
  parts: GitSourceParts
): Promise<void> {
  const snapshot: GitSourceSnapshot = {
    skills: parts.skills ? await writeSkills(files, folder) : [],
    mcp: parts.mcp ? await readMcpServers(files) : []
  }
  await writeSkillStateFile(join(folder, 'snapshot.json'), snapshot)
}

export async function readGitSourceSnapshot(folder: string): Promise<GitSourceSnapshot> {
  try {
    const snapshot: GitSourceSnapshot = JSON.parse(
      await readFile(join(folder, 'snapshot.json'), 'utf8')
    )
    return snapshot
  } catch {
    throw new GitSourceError('state-unreadable')
  }
}
