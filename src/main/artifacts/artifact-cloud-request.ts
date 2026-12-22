import type { ArtifactWriteRequest } from '../../shared/artifacts/artifacts'
import type { ArtifactRateLimitReplay } from './artifact-cloud-auth-context'

export type ArtifactWriteBody = {
  content: string
  contentType: ArtifactWriteRequest['contentType']
  fileName: string
  title?: string
}

export function artifactWriteBody(request: ArtifactWriteRequest): ArtifactWriteBody {
  return {
    content: request.content,
    contentType: request.contentType,
    fileName: request.fileName,
    ...(request.title ? { title: request.title } : {})
  }
}

type ArtifactRequestOptions = {
  method?: string
  body?: unknown
  editToken?: string
  idempotencyKey?: string
  rateLimitReplay?: ArtifactRateLimitReplay
}

export async function artifactRequest<T>(
  _apiUrl: string,
  _token: string,
  _path: string,
  _options: ArtifactRequestOptions = {}
): Promise<T> {
  throw new Error('Cloud artifact sharing is disabled in this build.')
}
