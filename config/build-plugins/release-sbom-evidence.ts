import type { UserConfig } from 'electron-vite'
import type { Plugin, Rollup } from 'vite'
import {
  MAIN_ENTRY_FILE_NAME,
  MAIN_RUNTIME_FILE_NAME,
  isMainCjsEntryShim
} from './main-cjs-entry-shim'
import { writeBundleEvidence } from '../scripts/release/sbom/bundle-evidence.mjs'

function renderedModuleIds(chunk: Rollup.OutputChunk): string[] {
  return Object.keys(chunk.modules).filter((id) => chunk.modules[id].renderedLength > 0)
}

export function recordBundleSbomEvidence(
  bundle: Rollup.OutputBundle,
  record: (bytes: string | Uint8Array, inputs: string[]) => void = writeBundleEvidence
): void {
  for (const output of Object.values(bundle)) {
    if (output.type !== 'chunk') {
      continue
    }
    const runtime =
      output.fileName === MAIN_ENTRY_FILE_NAME && isMainCjsEntryShim(output.code)
        ? bundle[MAIN_RUNTIME_FILE_NAME]
        : undefined
    if (runtime?.type === 'asset') {
      record(runtime.source, renderedModuleIds(output))
      record(output.code, [])
      continue
    }
    record(output.code, renderedModuleIds(output))
  }
}

export function createReleaseSbomEvidencePlugin(): Plugin {
  return {
    name: 'orca-release-sbom-evidence',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        recordBundleSbomEvidence(bundle)
      }
    }
  }
}

export function addReleaseSbomEvidence(config: UserConfig): UserConfig {
  if (process.env.ORCA_COLLECT_SBOM !== '1') {
    return config
  }
  for (const target of [config.main, config.preload, config.renderer]) {
    if (target) {
      target.plugins = [target.plugins, createReleaseSbomEvidencePlugin()]
    }
  }
  const worker = config.renderer?.worker
  if (worker) {
    const plugins = worker.plugins
    worker.plugins = () => [...(plugins?.() ?? []), createReleaseSbomEvidencePlugin()]
  }
  return config
}
