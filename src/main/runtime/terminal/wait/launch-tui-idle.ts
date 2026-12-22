import type { RuntimeTerminalWait } from '../../../../shared/terminal/runtime/runtime-terminal-contracts'
import type { OrcaRuntimeService } from '../../orca-runtime'

/** Wait for fresh worker TUI readiness. */
export function waitForLaunchTuiIdle(
  runtime: Pick<OrcaRuntimeService, 'waitForTerminal'>,
  handle: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<RuntimeTerminalWait> {
  return runtime.waitForTerminal(handle, {
    condition: 'tui-idle',
    timeoutMs,
    launchReadiness: true,
    ...(signal ? { signal } : {})
  })
}
