import type { UserConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import { writeBundleEvidence } from '../scripts/release/sbom/bundle-evidence.mjs'

export function createReleaseSbomEvidencePlugin(): Plugin {
  return {
    name: 'orca-release-sbom-evidence',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const output of Object.values(bundle)) {
          if (output.type === 'chunk') {
            writeBundleEvidence(
              output.code,
              Object.keys(output.modules).filter((id) => output.modules[id].renderedLength > 0)
            )
          }
        }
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
