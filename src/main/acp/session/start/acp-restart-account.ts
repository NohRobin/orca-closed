import type { AcpStructuredLaunch } from '../../launch/acp-structured-launch-resolution'

function resolvedLaunchAccount(launch: AcpStructuredLaunch) {
  const { launchAccount: account } = launch.spec
  const prepared = launch.preparedAccount
  const foreign = prepared !== undefined && 'foreign' in prepared
  if (account?.usedBy?.(launch) === false || foreign) {
    return null
  }
  return {
    account,
    login: prepared && !('foreign' in prepared) ? prepared : undefined
  }
}

export function sharedLaunchAccountKey(launch: AcpStructuredLaunch): string | undefined {
  const resolved = resolvedLaunchAccount(launch)
  return resolved ? (resolved.login?.key ?? resolved.account?.current() ?? undefined) : undefined
}

/** Selection the launch was prepared for (unlike `sharedLaunchAccountKey`, the login on disk). */
export function launchAccountTarget(launch: AcpStructuredLaunch): string | undefined {
  const resolved = resolvedLaunchAccount(launch)
  return resolved ? (resolved.login?.target ?? resolved.account?.current() ?? undefined) : undefined
}

const ACCOUNT_NOTE = ' account='

/** The kept agent's launch note also names the login it launched on. */
export const withAccountNote = (note: string, key: string | undefined): string =>
  `${note}${ACCOUNT_NOTE}${JSON.stringify(key ?? null)}`

/** `?`: a note from a build that didn't say, so its login is unknown. */
export function splitAccountNote(note: string | undefined): {
  note: string | undefined
  key: string | undefined
} {
  const at = note?.lastIndexOf(ACCOUNT_NOTE) ?? -1
  if (note === undefined || at === -1) {
    return { note, key: '?' }
  }
  let key: unknown
  try {
    key = JSON.parse(note.slice(at + ACCOUNT_NOTE.length))
  } catch {
    key = '?'
  }
  return {
    note: note.slice(0, at),
    key: key === null ? undefined : typeof key === 'string' ? key : '?'
  }
}
