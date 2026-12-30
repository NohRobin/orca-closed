import { join } from 'node:path'
import {
  BUNDLED_NODE_ARCHIVES_DIR,
  pinnedNodeRuntimeAsset,
  type NodeRuntimeTarget
} from '../../shared/node-runtime/node-runtime-pin'

/** Where the installer puts a Node archive it ships for remote hosts; the file may not exist. */
export function bundledNodeRuntimeArchive(target: NodeRuntimeTarget): string | undefined {
  return process.resourcesPath
    ? join(process.resourcesPath, BUNDLED_NODE_ARCHIVES_DIR, pinnedNodeRuntimeAsset(target).archive)
    : undefined
}
