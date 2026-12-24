import { posix } from 'node:path'
import { runWslProcess } from './wsl-runner'

const OUTPUT_MARK = 'orca-guest-config'
const READ_TIMEOUT_MS = 10_000

export type WslGuestConfig = {
  env: Record<string, string>
  files: { path: string; text: string }[]
}

/** A guest script that prints its environment, then each file `body` names with `f <path>`. */
export function wslGuestConfigScript(body: string): string {
  return `
b() { base64 | tr -d '\\n'; }
f() { if [ -f "$1" ]; then printf '\\n${OUTPUT_MARK} file '; printf %s "$1" | b; printf ' '; if [ -r "$1" ]; then head -c 1048576 "$1" | b; else printf unreadable | b; fi; fi; }
printf '\\n${OUTPUT_MARK} env '; env -0 | b
${body}
printf '\\n'
`
}

const decode = (text: string | undefined): string =>
  Buffer.from(text ?? '', 'base64').toString('utf8')

export function parseWslGuestConfig(stdout: string): WslGuestConfig {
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
 *  answer has an empty environment. */
export async function readWslGuestConfig(input: {
  distro: string | undefined
  cwd: string | undefined
  script: string
  env?: Readonly<Record<string, string>>
}): Promise<WslGuestConfig> {
  const result = await runWslProcess({
    distro: input.distro,
    loginPath: 'none',
    ...(input.cwd?.startsWith('/') ? { cwd: input.cwd } : {}),
    program: '/bin/sh',
    args: ['-c', '"${SHELL:-/bin/sh}" -ilc \'exec /bin/sh -c "$ORCA_READ_GUEST_CONFIG"\''],
    env: { ...input.env, ORCA_READ_GUEST_CONFIG: input.script },
    timeoutMs: READ_TIMEOUT_MS,
    maxOutputBytes: 8 * 1_048_576
  }).catch(() => null)
  return parseWslGuestConfig(result?.stdout ?? '')
}
