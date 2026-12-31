import type { Rollup } from 'vite'
import { describe, expect, it } from 'vitest'
import {
  MAIN_ENTRY_FILE_NAME,
  MAIN_RUNTIME_FILE_NAME,
  createMainCjsEntryShimPlugin
} from '../../../build-plugins/main-cjs-entry-shim'
import { recordBundleSbomEvidence } from '../../../build-plugins/release-sbom-evidence'

function makeChunk(
  fileName: string,
  code: string,
  modules: Record<string, { renderedLength: number }>
): Rollup.OutputChunk {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the OutputChunk fields read by the shim and SBOM plugins are needed.
  return {
    type: 'chunk',
    fileName,
    code,
    modules
  } as unknown as Rollup.OutputChunk
}

describe('release-sbom-evidence with main-cjs-entry-shim', () => {
  it('attributes main bundle modules to main-runtime.js and records an empty module list for the index.js shim', () => {
    const runtimeCode = '/* main bundle body */\nmodule.exports = { ok: true }\n'
    const helperCode = '/* helper chunk */\nmodule.exports = 1\n'
    const bundle: Rollup.OutputBundle = {
      [MAIN_ENTRY_FILE_NAME]: makeChunk(MAIN_ENTRY_FILE_NAME, runtimeCode, {
        '/repo/node_modules/zod/index.js': { renderedLength: 420 },
        '/repo/node_modules/semver/index.js': { renderedLength: 0 },
        '/repo/src/main/index.ts': { renderedLength: 100 }
      }),
      'chunks/helper.js': makeChunk('chunks/helper.js', helperCode, {
        '/repo/node_modules/tldts/index.js': { renderedLength: 250 }
      })
    }

    const shimPlugin = createMainCjsEntryShimPlugin()
    const hook = shimPlugin.generateBundle
    const generateBundle = typeof hook === 'function' ? hook : hook?.handler
    expect(generateBundle).toBeTypeOf('function')

    const pluginContext = {
      emitFile(emitted: { type: 'asset'; fileName: string; source: string | Uint8Array }) {
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: emulate Rollup adding emitted assets to the bundle map.
        bundle[emitted.fileName] = {
          type: 'asset',
          fileName: emitted.fileName,
          source: emitted.source
        } as unknown as Rollup.OutputAsset
        return emitted.fileName
      }
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal PluginContext for generateBundle.
    generateBundle!.call(pluginContext as never, {} as never, bundle, false)

    const recorded: { bytes: string | Uint8Array; inputs: string[] }[] = []
    recordBundleSbomEvidence(bundle, (bytes, inputs) => {
      recorded.push({ bytes, inputs })
    })

    const shimEntry = bundle[MAIN_ENTRY_FILE_NAME]
    expect(shimEntry?.type).toBe('chunk')
    const runtimeAsset = bundle[MAIN_RUNTIME_FILE_NAME]
    expect(runtimeAsset?.type).toBe('asset')

    expect(recorded).toEqual([
      {
        bytes: runtimeCode,
        inputs: ['/repo/node_modules/zod/index.js', '/repo/src/main/index.ts']
      },
      {
        bytes: shimEntry.type === 'chunk' ? shimEntry.code : '',
        inputs: []
      },
      {
        bytes: helperCode,
        inputs: ['/repo/node_modules/tldts/index.js']
      }
    ])
  })
})
