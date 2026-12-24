import { mkdtemp, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parse as parseJsonc, type ParseError } from 'jsonc-parser'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { getAppEnvironment, hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import {
  openLocalRegularFile,
  readLocalFileBounded
} from '../../filesystem/local-file-io/local-regular-file-read'
import { openCodeModelConfigFiles } from '../model-launch/opencode-model-config-files'
import type { HostAddressLookup } from './internal-model-host'
import {
  decideOpenCodeProviders,
  limitOpenCodeInlineConfig,
  type OpenCodeConfigDocument,
  type OpenCodeProviderDecision
} from './opencode-provider-policy'

const MAX_CONFIG_BYTES = 1_048_576

export type OpenCodeProviderGuard = OpenCodeProviderDecision & {
  /** What the launch must set, `OPENCODE_CONFIG_CONTENT` always among it. */
  env: Record<string, string> & { OPENCODE_CONFIG_CONTENT: string }
}

export type OpenCodeProviderGuardInput = {
  env: Readonly<Record<string, string | undefined>>
  directory: string
  homePath?: string
  resolveHost?: HostAddressLookup
}

export function parseOpenCodeConfigText(text: string): Record<string, unknown> | null {
  const errors: ParseError[] = []
  const parsed: unknown = parseJsonc(text.replace(/^\uFEFF/, ''), errors, {
    allowTrailingComma: true
  })
  return errors.length === 0 && isRecord(parsed) ? parsed : null
}

async function readSmallFile(path: string): Promise<string | null> {
  const opened = await openLocalRegularFile(path).catch(() => null)
  if (!opened) {
    return null
  }
  try {
    return opened.stats.size > MAX_CONFIG_BYTES
      ? null
      : (await readLocalFileBounded(opened.handle, MAX_CONFIG_BYTES, opened.stats.size)).toString(
          'utf8'
        )
  } catch {
    return null
  } finally {
    await opened.handle.close().catch(() => undefined)
  }
}

/** Where an administrator deploys OpenCode settings for the whole computer. */
function managedConfigDirectory(env: OpenCodeProviderGuardInput['env']): string {
  if (process.platform === 'darwin') {
    return '/Library/Application Support/opencode'
  }
  return process.platform === 'win32'
    ? join(env.ProgramData ?? env.PROGRAMDATA ?? 'C:\\ProgramData', 'opencode')
    : '/etc/opencode'
}

/** OpenCode's bundled list of hosted providers is replaced by this file. It must outlive the app: a
 *  missing file brings the bundled list back. */
async function emptyModelCatalogPath(): Promise<string> {
  const directory = hasAppEnvironment()
    ? getAppEnvironment().getPath('userData')
    : await mkdtemp(join(tmpdir(), 'orca-opencode-models-'))
  const path = join(directory, 'opencode-no-hosted-models.json')
  if ((await readSmallFile(path)) !== '{}') {
    await writeFile(path, '{}')
  }
  return path
}

export async function guardOpenCodeDocuments(
  documents: readonly OpenCodeConfigDocument[],
  input: Pick<OpenCodeProviderGuardInput, 'env' | 'resolveHost'>
): Promise<OpenCodeProviderGuard> {
  // Neither release starts from an unreadable inline config, so replacing it loses nothing.
  const inline = parseOpenCodeConfigText(input.env.OPENCODE_CONFIG_CONTENT?.trim() || '{}') ?? {}
  const decision = await decideOpenCodeProviders(
    [...documents, { config: inline }],
    input.env,
    input.resolveHost
  )
  return {
    ...decision,
    env: { OPENCODE_CONFIG_CONTENT: limitOpenCodeInlineConfig(inline, decision) }
  }
}

/** Limits a launch in `directory` to the user's own internal providers. Without this OpenCode adds
 *  its hosted models by itself and picks one whenever nothing else is configured. */
export async function guardOpenCodeProviders(
  input: OpenCodeProviderGuardInput
): Promise<OpenCodeProviderGuard> {
  // OpenCode asks the OS for its home, which on Windows is never HOME.
  const homePath =
    input.homePath ??
    (process.platform === 'win32' ? input.env.USERPROFILE : input.env.HOME) ??
    homedir()
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(input.env)) {
    if (value !== undefined) {
      env[key] = value
    }
  }
  const managed = managedConfigDirectory(env)
  const files = [
    ...openCodeModelConfigFiles({ env, homePath, directory: input.directory }),
    ...['opencode.json', 'opencode.jsonc'].map((name) => join(managed, name))
  ]
  const documents = await Promise.all(
    files.map(async (file): Promise<OpenCodeConfigDocument | null> => {
      const text = await readSmallFile(file)
      const config = text === null ? null : parseOpenCodeConfigText(text)
      return (
        config && {
          config,
          readReference: (path) =>
            readSmallFile(
              path.startsWith('~/') ? join(homePath, path.slice(2)) : resolve(dirname(file), path)
            )
        }
      )
    })
  )
  const guard = await guardOpenCodeDocuments(
    documents.filter((document) => document !== null),
    { env, resolveHost: input.resolveHost }
  )
  return guard.reopened
    ? { ...guard, env: { ...guard.env, OPENCODE_MODELS_PATH: await emptyModelCatalogPath() } }
    : guard
}
