import { expect, it } from 'vitest'
import { orcadTemplateCommonFilenames } from '../../../../src/shared/remote-runtime/orcad-distribution/orcad-artifacts.ts'
import { ORCAD_CHILD_ENTRY_POINTS, orcadChildOutputFilename } from './orcad-entry-build.mjs'

// Removing an agent once left its workers listed, so the remote host's server refused to start.
it('builds every worker entry the server lists as its own', () => {
  const built = new Set(Object.values(ORCAD_CHILD_ENTRY_POINTS).map(orcadChildOutputFilename))
  const listed = orcadTemplateCommonFilenames([]).filter((name) => /^[\w-]+-entry\.js$/.test(name))
  expect(listed).toContain('daemon-entry.js')
  expect(listed.filter((name) => !built.has(name))).toEqual([])
})
