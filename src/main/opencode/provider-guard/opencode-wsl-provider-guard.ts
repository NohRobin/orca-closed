import { readWslGuestConfig, wslGuestConfigScript } from '../../wsl/execution/wsl-guest-config-read'
import {
  guardOpenCodeDocuments,
  parseOpenCodeConfigText,
  type OpenCodeProviderGuard
} from './opencode-provider-guard'
import type { HostAddressLookup } from './internal-model-host'

/** Prints the guest's environment and every config file OpenCode merges, lowest precedence first. */
export const WSL_OPENCODE_CONFIG_SCRIPT = wslGuestConfigScript(`
d() { f "$1/opencode.json"; f "$1/opencode.jsonc"; }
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
`)

/** A guest that does not answer allows nothing. */
export async function guardWslOpenCodeProviders(input: {
  distro: string | undefined
  cwd: string | undefined
  env: Readonly<Record<string, string>>
  resolveHost?: HostAddressLookup
}): Promise<OpenCodeProviderGuard> {
  const guest = await readWslGuestConfig({
    distro: input.distro,
    cwd: input.cwd,
    script: WSL_OPENCODE_CONFIG_SCRIPT
  })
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
