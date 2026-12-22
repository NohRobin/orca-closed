import type { ArtifactWriteRequest } from '../../../../shared/artifacts/artifacts'
import {
  ARTIFACT_MAX_CONTENT_BYTES,
  ARTIFACT_MAX_REQUEST_BYTES,
  artifactContentByteLength,
  artifactWriteRequestByteLength
} from '../../../../shared/artifacts/artifacts'

export type ArtifactPublishPreparationErrorCode =
  | 'empty'
  | 'too-large'
  | 'unreadable'
  | 'visual-unreadable'
  | 'unsupported'
  | 'binary'

export class ArtifactPublishPreparationError extends Error {
  constructor(readonly code: ArtifactPublishPreparationErrorCode) {
    super(code)
  }
}

export function validateArtifactPublishRequest(
  request: ArtifactWriteRequest
): ArtifactWriteRequest {
  if (!request.content) {
    throw new ArtifactPublishPreparationError('empty')
  }
  if (
    artifactContentByteLength(request.content) > ARTIFACT_MAX_CONTENT_BYTES ||
    artifactWriteRequestByteLength(request) > ARTIFACT_MAX_REQUEST_BYTES
  ) {
    throw new ArtifactPublishPreparationError('too-large')
  }
  return request
}
