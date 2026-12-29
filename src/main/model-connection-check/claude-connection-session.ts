import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isRecord } from '../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { CLAUDE_OUTBOUND_GUARD_ENV_KEYS } from '../../shared/agent-launch/environment/agent-outbound-guard-env'
import {
  overlayEnvironmentVariables,
  readEnvironmentVariable
} from '../../shared/shell/launch/environment-overlay'
import { parseJsonWithoutByteOrderMark } from '../../shared/text/byte-order-mark'
import { guardClaudeEndpoint } from '../claude/provider-guard/claude-endpoint-guard'
import type { ClaudeEnvLayer } from '../claude/provider-guard/claude-endpoint-policy'
import { readClaudeSettingsLayers } from '../claude/provider-guard/claude-settings-layers'
import { INTERNAL_MODEL_HOSTS_ENV } from '../opencode/provider-guard/internal-model-host'
import { resolveClaudeSettingsFilePath } from '../claude/configuration/claude-user-settings-file'
import { MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES } from '../text-generation/execution/source-control-generation-limits'
import { ModelConnectionError, modelConnectionProblemFrom } from './model-connection-problem'
import type { ConnectionSession, ConnectionSessionInput } from './model-connection-session'

/** The user's settings file is not loaded (its permissions could reach other folders), so the parts
 *  that choose the model and the key are handed over here. */
async function claudeModelSettings(env: NodeJS.ProcessEnv): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = parseJsonWithoutByteOrderMark(
      await readFile(resolveClaudeSettingsFilePath(env), 'utf8')
    )
    const settings = isRecord(parsed) ? parsed : {}
    return Object.fromEntries(
      ['model', 'apiKeyHelper'].flatMap((key) => (settings[key] ? [[key, settings[key]]] : []))
    )
  } catch {
    return {}
  }
}

const LAUNCH_ONLY_VARIABLES = new Set<string>([
  INTERNAL_MODEL_HOSTS_ENV,
  ...CLAUDE_OUTBOUND_GUARD_ENV_KEYS
])

/** What decides which addresses are internal, and what stays switched off, is the launch's alone. */
const withoutGuardVariables = (env: ClaudeEnvLayer['env']): ClaudeEnvLayer['env'] =>
  Object.fromEntries(
    Object.entries(env).filter(([name]) => !LAUNCH_ONLY_VARIABLES.has(name.toUpperCase()))
  )

function readResult(stdout: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(stdout)
    const result = Array.isArray(parsed)
      ? parsed.findLast((entry) => isRecord(entry) && entry.type === 'result')
      : parsed
    return isRecord(result) ? result : null
  } catch {
    return null
  }
}

function runClaude(
  input: ConnectionSessionInput,
  env: NodeJS.ProcessEnv,
  args: string[],
  prompt: string,
  signal: AbortSignal
): Promise<string> {
  signal.throwIfAborted()
  const child = input.spawn({
    binary: input.binary,
    args: [...input.prefixArgs, ...args],
    cwd: input.workFolder,
    env,
    stdinMode: 'pipe',
    useCwdForNative: true
  })
  let stdout = ''
  let stderr = ''
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
    if (stdout.length < MAX_SOURCE_CONTROL_AGENT_OUTPUT_BYTES) {
      stdout += chunk
    }
  })
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-16_384)
  })
  let stopping: Promise<void> | undefined
  const stop = (): void => {
    stopping ??= input.stop(child).catch(() => undefined)
  }
  signal.addEventListener('abort', stop, { once: true })
  child.stdin?.on('error', () => undefined)
  child.stdin?.end(prompt)
  return new Promise<string>((resolve, reject) => {
    child.once('error', () => reject(new ModelConnectionError('cliFailed')))
    child.once('close', (code: number | null) => {
      if (signal.aborted) {
        reject(signal.reason)
        return
      }
      const result = readResult(stdout)
      if (code === 0 && result?.is_error !== true && typeof result?.result === 'string') {
        resolve(result.result)
        return
      }
      const problem = modelConnectionProblemFrom(result ?? `${stdout}\n${stderr}`)
      reject(new ModelConnectionError(!result && problem === 'unknown' ? 'cliFailed' : problem))
    })
  }).finally(async () => {
    signal.removeEventListener('abort', stop)
    await stopping
  })
}

export async function openClaudeConnection(
  input: ConnectionSessionInput
): Promise<ConnectionSession> {
  const { workFolder: cwd } = input
  const settings = JSON.stringify({
    ...(await claudeModelSettings(input.env)),
    disableAllHooks: true
  })
  // The files stay files here, as in a chat, so none of them can vouch for its own address.
  const guarded = await guardClaudeEndpoint({
    env: input.env,
    cwd,
    args: [...input.prefixArgs, '--settings', settings]
  })
  const layers = await readClaudeSettingsLayers({ env: input.env, cwd }).catch(() => [])
  const withFiles = (env: Readonly<Record<string, string | undefined>>) =>
    layers.reduce(
      (merged, layer) =>
        overlayEnvironmentVariables(merged, withoutGuardVariables(layer.env), process.platform),
      env
    )
  if (!guarded) {
    const address = readEnvironmentVariable(
      withFiles(input.env),
      'ANTHROPIC_BASE_URL',
      process.platform
    )
    throw new ModelConnectionError(address?.trim() ? 'addressBlocked' : 'addressMissing')
  }
  const configFolder = join(input.ownFolder, 'claude')
  await mkdir(configFolder)
  const env = {
    // A token in a file replaces the guard's stand-in, as when Claude reads the file itself.
    ...withFiles(overlayEnvironmentVariables(input.env, guarded, process.platform)),
    ANTHROPIC_BASE_URL: guarded.ANTHROPIC_BASE_URL,
    // Its own folder, so the user's chat list and project list never learn about the check.
    CLAUDE_CONFIG_DIR: configFolder,
    CLAUDE_CODE_MAX_RETRIES: '1'
  }
  return {
    urls: [guarded.ANTHROPIC_BASE_URL!],
    ask: (prompt, { readsFiles, signal }) =>
      runClaude(
        input,
        env,
        [
          '-p',
          '--no-session-persistence',
          '--output-format',
          'json',
          `--tools=${readsFiles ? 'Read' : ''}`,
          '--permission-mode',
          'dontAsk',
          '--strict-mcp-config',
          '--setting-sources=',
          '--settings',
          settings
        ],
        prompt,
        signal
      )
  }
}
