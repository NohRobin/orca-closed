// External ACP Registry downloads are disabled in air-gapped builds.

import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { isMuslHost } from '../../node-runtime/linux-libc-probe'

const binaryTargetSchema = lazyZodSchema(() =>
  z.object({
    archive: z.string().url(),
    cmd: z.string().min(1),
    sha256: z
      .string()
      .regex(/^[a-fA-F0-9]{64}$/)
      .transform((sha) => sha.toLowerCase())
      .optional()
  })
)

const registryAgentSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1),
    version: z.string().regex(/^\d[0-9A-Za-z.+-]*$/),
    distribution: z.object({ binary: z.record(z.string(), binaryTargetSchema).optional() })
  })
)

export type AcpRegistryAgent = z.infer<typeof registryAgentSchema>
export type AcpRegistryBinaryTarget = z.infer<typeof binaryTargetSchema>

export async function acpRegistryAgent(
  _id: string,
  _signal?: AbortSignal
): Promise<AcpRegistryAgent | null> {
  return null
}

export function knownAcpRegistryAgent(_id: string): AcpRegistryAgent | null | undefined {
  return null
}

export function acpRegistryTarget(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  musl: boolean = isMuslHost()
): string | null {
  const cpu = arch === 'arm64' ? 'aarch64' : arch === 'x64' ? 'x86_64' : null
  const os =
    platform === 'darwin'
      ? 'darwin'
      : platform === 'linux'
        ? 'linux'
        : platform === 'win32'
          ? 'windows'
          : null
  return cpu && os ? `${os}-${cpu}${os === 'linux' && musl ? '-musl' : ''}` : null
}
