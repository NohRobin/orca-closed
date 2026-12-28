import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readlinkSync,
  realpathSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { renameFileWithWindowsRetry } from '../../../file-write/windows-retry-file-operations'

function isEnoentError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

// Why: atomic rename on a dotfiles symlink replaces the link itself; resolving canonical target updates the real repo file.
export function resolveCanonicalPluginWritePath(pluginPath: string): string {
  const visited = new Set<string>()
  let current = pluginPath
  for (let depth = 0; depth <= 40; depth++) {
    let link: string | null
    try {
      link = lstatSync(current).isSymbolicLink() ? readlinkSync(current) : null
    } catch (error) {
      if (isEnoentError(error)) {
        return current
      }
      throw error
    }
    if (link === null) {
      if (depth > 0) {
        // Why: throws if the link still dangles, so an unrelated existing file is never overwritten.
        statSync(pluginPath)
      }
      return current
    }
    // Resolve existing symlinks via realpath; follow dangling readlink chains so atomic writes create the intended target without replacing the link.
    if (depth === 0) {
      try {
        return realpathSync.native(pluginPath)
      } catch (error) {
        if (!isEnoentError(error)) {
          throw error
        }
      }
    }
    if (visited.has(current)) {
      throw new Error(`Symbolic link loop detected resolving "${pluginPath}"`)
    }
    visited.add(current)
    // Why: the OS follows a link from its real folder, and `..` after a linked folder leaves that link's target.
    const segments = process.platform === 'win32' ? [link] : link.split('/')
    const name = segments.pop() ?? ''
    let folder = link.startsWith('/') ? '/' : dirname(current)
    for (const segment of ['.', ...segments]) {
      folder = join(folder, segment)
      try {
        folder = realpathSync.native(folder)
      } catch (error) {
        if (!isEnoentError(error)) {
          throw error
        }
      }
    }
    current = resolve(folder, name)
  }
  throw new Error(`Too many levels of symbolic links resolving "${pluginPath}"`)
}

// Sibling-temp rename prevents reloads from seeing partial or missing plugin files.
function writeAtomicFile(targetPath: string, content: string): void {
  const dir = dirname(targetPath)
  mkdirSync(dir, { recursive: true })
  let existingMode: number | undefined
  try {
    existingMode = statSync(targetPath).mode & 0o777
  } catch {}
  const tmpPath = join(dir, `.${basename(targetPath)}.${process.pid}.${randomUUID()}.tmp`)
  try {
    writeFileSync(tmpPath, content, { encoding: 'utf8', mode: existingMode })
    if (existingMode !== undefined) {
      chmodSync(tmpPath, existingMode)
    }
    renameFileWithWindowsRetry(tmpPath, targetPath)
  } finally {
    if (existsSync(tmpPath)) {
      try {
        unlinkSync(tmpPath)
      } catch {}
    }
  }
}

// Atomically replace the canonical target, preserving dotfile symlinks.
export function writeCanonicalOpenCodePluginAtomically(pluginPath: string, source: string): void {
  const targetPath = resolveCanonicalPluginWritePath(pluginPath)
  writeAtomicFile(targetPath, source)
}

// Replace overlay links themselves; never follow them into user configuration.
export function writeOverlayOpenCodePluginAtomically(pluginPath: string, source: string): void {
  writeAtomicFile(pluginPath, source)
}
