import { expect, it } from 'vitest'
import { gitSourceErrorOf } from './git-source-failure'

it('reads a download cut off midway as a lost connection, and a server error as neither', () => {
  const cut = new Error(
    'error: RPC failed; curl 18 transfer closed with outstanding read data remaining\nfatal: early EOF\nfatal: index-pack failed'
  )
  expect(gitSourceErrorOf(cut).code).toBe('network')
  const serverError = new Error(
    'error: RPC failed; HTTP 500 curl 22 The requested URL returned 500'
  )
  expect(gitSourceErrorOf(serverError).code).toBe('failed')
})
