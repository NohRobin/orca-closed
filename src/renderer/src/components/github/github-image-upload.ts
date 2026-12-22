import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type GitHubAttachmentTarget = Record<string, unknown>

export type GitHubImageUploadAddress = {
  runtime: RuntimeClientTarget
  target: GitHubAttachmentTarget
}

export function captureGitHubImageUpload(
  _address: GitHubImageUploadAddress
): (file: File, signal?: AbortSignal) => Promise<string> {
  return async () => {
    throw new Error('Image uploads are unavailable.')
  }
}
