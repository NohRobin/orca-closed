import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { EmulatorError } from '../emulator-errors'
import { SCRCPY_SERVER_VERSION } from './scrcpy-server-deploy'

const MIN_VALID_BYTES = 10_000

export function scrcpyServerJarPath(): string {
  return join(
    getAppEnvironment().getPath('userData'),
    'scrcpy',
    `scrcpy-server-v${SCRCPY_SERVER_VERSION}.jar`
  )
}

export function isScrcpyServerJarReady(): boolean {
  try {
    const path = scrcpyServerJarPath()
    return existsSync(path) && statSync(path).size >= MIN_VALID_BYTES
  } catch {
    return false
  }
}

export async function ensureScrcpyServerJar(): Promise<string> {
  const path = scrcpyServerJarPath()
  if (isScrcpyServerJarReady()) {
    return path
  }
  throw new EmulatorError(
    'emulator_helper_failed',
    `External scrcpy server downloads are disabled in this build. Pre-stage scrcpy-server-v${SCRCPY_SERVER_VERSION}.jar at ${path}.`
  )
}
