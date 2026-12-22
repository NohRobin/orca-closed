export const MAX_RESPONSE_BYTES = 1024 * 1024

export async function postJsonForJson(
  _url: string,
  _body: unknown,
  _timeoutMs: number
): Promise<unknown> {
  throw new Error('External diagnostic uploads are disabled in this build.')
}

export async function postBodyForJson(_args: {
  readonly url: string
  readonly body: string
  readonly headers: Record<string, string>
  readonly timeoutMs: number
}): Promise<unknown> {
  throw new Error('External diagnostic uploads are disabled in this build.')
}
