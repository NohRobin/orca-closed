import {
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId,
  type ExecutionHostId
} from '../../execution-host/execution-host'
import { isWslUncPath } from '../../file-access/wsl-paths'

/** Share host eligibility for SSH history resume across desktop/mobile. */
export function canResumeAiVaultSessionOnSshHost(args: {
  sessionFilePath: string | null | undefined
  sessionExecutionHostId?: ExecutionHostId | null
  targetExecutionHostId?: ExecutionHostId | null
}): boolean {
  const sessionHost = normalizeExecutionHostId(args.sessionExecutionHostId)
  const targetHost = normalizeExecutionHostId(args.targetExecutionHostId)
  if (sessionHost && targetHost && sessionHost === targetHost) {
    return true
  }
  // Locally scanned WSL UNC transcripts may resume through SSH into that distro (#6270); other local paths do not exist remotely.
  return (
    (sessionHost ?? LOCAL_EXECUTION_HOST_ID) === LOCAL_EXECUTION_HOST_ID &&
    Boolean(args.sessionFilePath && isWslUncPath(args.sessionFilePath))
  )
}
