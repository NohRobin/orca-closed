import type { AcpLaunchSpec } from './acp-launch-contract'

/** Later layers win. */
export function acpSessionStartMeta(
  spec: Pick<AcpLaunchSpec, 'sessionMeta'>,
  ...layers: (Readonly<Record<string, unknown>> | undefined)[]
): { _meta?: Record<string, unknown> } {
  const meta: Record<string, unknown> = Object.assign({}, spec.sessionMeta, ...layers)
  return Object.keys(meta).length ? { _meta: meta } : {}
}

/** Session-open `_meta` and `additionalDirectories` for `session/new`, `load`, and `resume`. */
export function acpSessionOpenFields(
  launch: {
    spec: Pick<AcpLaunchSpec, 'sessionMeta'>
    sessionMeta?: Readonly<Record<string, unknown>>
    resumeSessionMeta?: Readonly<Record<string, unknown>>
    sessionMetaOptional?: true
    additionalDirectories?: readonly string[]
  },
  resolvedMeta: Readonly<Record<string, unknown>> | undefined,
  sessionMetaRefused: boolean,
  resume: boolean
): { _meta?: Record<string, unknown>; additionalDirectories?: string[] } {
  const launchMeta = sessionMetaRefused
    ? undefined
    : resume
      ? launch.resumeSessionMeta
      : launch.sessionMeta
  return {
    ...acpSessionStartMeta(launch.spec, resolvedMeta, launchMeta),
    ...(!sessionMetaRefused && launch.additionalDirectories?.length
      ? { additionalDirectories: [...launch.additionalDirectories] }
      : {})
  }
}
