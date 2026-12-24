import { posix } from 'node:path'
import { runWslProcess } from '../../wsl/execution/wsl-runner'
import {
  guardOpenCodeDocuments,
  parseOpenCodeConfigText,
  type OpenCodeProviderGuard
} from './opencode-provider-guard'
import type { HostAddressLookup } from './internal-model-host'

const OUTPUT_MARK = 'orca-opencode-config'
const READ_TIMEOUT_MS = 10_000

/** Prints the guest's environment and every config file OpenCode merges, lowest precedence first. */
export const WSL_OPENCODE_CONFIG_SCRIPT = `
b() { base64 | tr -d '\\n'; }
f() { if [ -f "$1" ]; then printf '\\n${OUTPUT_MARK} file '; printf %s "$1" | b; printf ' '; head -c 1048576 "$1" | b; fi; }
d() { f "$1/opencode.json"; f "$1/opencode.jsonc"; }
printf '\\n${OUTPUT_MARK} env '; env -0 | b
g="\${XDG_CONFIG_HOME:-$HOME/.config}/opencode"
f "$g/config.json"; d "$g"
if [ -n "$OPENCODE_CONFIG" ]; then f "$OPENCODE_CONFIG"; fi
d "$HOME/.opencode"
a=; p=$PWD
while :; do a="$p
$a"; if [ "$p" = / ]; then break; fi; p=$(dirname "$p"); done
printf %s "$a" | while IFS= read -r p; do d "$p"; done
printf %s "$a" | while IFS= read -r p; do d "$p/.opencode"; done
if [ -n "$OPENCODE_CONFIG_DIR" ]; then d "$OPENCODE_CONFIG_DIR"; fi
d /etc/opencode
printf '\\n'
`

const decode = (text: string | undefined): string =>
  Buffer.from(text ?? '', 'base64').toString('utf8')

export function parseWslOpenCodeConfigOutput(stdout: string): {
  env: Record<string, string>
  files: { path: string; text: string }[]
} {
  const env: Record<string, string> = {}
  const files: { path: string; text: string }[] = []
  for (const line of stdout.split(/\r?\n/)) {
    const [mark, kind, first, second] = line.split(' ')
    if (mark !== OUTPUT_MARK) {
      continue
    }
    if (kind === 'file') {
      files.push({ path: posix.normalize(decode(first)), text: decode(second) })
      continue
    }
    for (const entry of decode(first).split('\0')) {
      const separator = entry.indexOf('=')
      if (separator > 0) {
        env[entry.slice(0, separator)] = entry.slice(separator + 1)
      }
    }
  }
  return { env, files }
}

/** The host cannot see guest config, so the guest's own login shell reads it. A guest that does not
 *  answer allows nothing. */
export async function guardWslOpenCodeProviders(input: {
  distro: string | undefined
  cwd: string | undefined
  env: Readonly<Record<string, string>>
  resolveHost?: HostAddressLookup
}): Promise<OpenCodeProviderGuard> {
  const result = await runWslProcess({
    distro: input.distro,
    loginPath: 'none',
    ...(input.cwd?.startsWith('/') ? { cwd: input.cwd } : {}),
    program: '/bin/sh',
    args: ['-c', '"${SHELL:-/bin/sh}" -ilc \'exec /bin/sh -c "$ORCA_OPENCODE_READ_CONFIG"\''],
    env: { ORCA_OPENCODE_READ_CONFIG: WSL_OPENCODE_CONFIG_SCRIPT },
    timeoutMs: READ_TIMEOUT_MS,
    maxOutputBytes: 8 * 1_048_576
  }).catch(() => null)
  const guest = parseWslOpenCodeConfigOutput(result?.stdout ?? '')
  const content = input.env.OPENCODE_CONFIG_CONTENT ?? guest.env.OPENCODE_CONFIG_CONTENT
  const guard = await guardOpenCodeDocuments(
    guest.files.flatMap(({ text }) => {
      const config = parseOpenCodeConfigText(text)
      return config ? [{ config }] : []
    }),
    {
      env: { ...guest.env, ...(content === undefined ? {} : { OPENCODE_CONFIG_CONTENT: content }) },
      resolveHost: input.resolveHost
    }
  )
  // Closing a reopened provider takes a file inside the guest, which nothing here can promise.
  return guard.reopened ? { ...guard, allowed: [] } : guard
}
