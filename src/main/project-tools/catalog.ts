import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { qualityChecks, type ProjectCommand } from '../../shared/project-tools'

const groups = {
  개발: ['dev', 'preview', 'storybook'],
  빌드: ['build', 'jex', 'jex:audit'],
  다국어: ['i18n', 'i18n:check'],
  검사: ['type-check', 'lint', 'format', 'test:affected', 'e2e', 'report']
}
const profileSchema = lazyZodSchema(() => {
  const port = z.number().int().min(1).max(65535)
  return z
    .object({
      groups: z
        .record(z.string().min(1).max(60), z.array(z.string().regex(/^[a-zA-Z0-9][\w:.-]*$/)))
        .optional(),
      server: z
        .object({
          host: z.enum(['localhost', '127.0.0.1']).optional(),
          dev: port.optional(),
          preview: port.optional(),
          storybook: port.optional()
        })
        .strict()
        .optional()
    })
    .strict()
})

async function missingNodeEntry(root: string, body: string) {
  for (const match of body.matchAll(
    /(?:^|[&|;]\s*)(?:cross-env(?:-shell)?\s+)?(?:\w+=[^\s&|;]*\s+)*node(?:\.exe)?\s+(?:"([^"]+)"|'([^']+)'|([^\s&|;]+))/g
  )) {
    const file = match[1] ?? match[2] ?? match[3] ?? ''
    if (
      file.startsWith('-') ||
      isAbsolute(file) ||
      /[:$%]/.test(file) ||
      file.split(/[\\/]/).includes('..') ||
      !/\.[cm]?[jt]s$/i.test(file)
    ) {
      continue
    }
    const entry = await lstat(join(root, file)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
        throw error
      }
    })
    if (!entry || entry.isDirectory()) {
      return file
    }
  }
  return undefined
}
async function read(root: string, name: string) {
  const path = join(root, name)
  const file = await lstat(path)
  if (!file.isFile() || file.size > 1024 * 1024) {
    throw new Error(`${name} 파일 형식 또는 크기를 확인하세요.`)
  }
  return readFile(path, 'utf8')
}
async function optional(root: string, name: string) {
  try {
    return await read(root, name)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return ''
    }
    throw error
  }
}
export async function catalog(root: string) {
  const manifest = await read(root, 'package.json')
  const directory = await lstat(join(root, '.orca')).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') {
      throw error
    }
  })
  if (directory?.isSymbolicLink()) {
    throw new Error('.orca 심볼릭 링크는 허용되지 않습니다.')
  }
  const profile = directory?.isDirectory() ? await optional(root, join('.orca', 'dev.json')) : ''
  const scripts = z
    .object({ scripts: z.record(z.string(), z.string()).default({}) })
    .parse(JSON.parse(manifest)).scripts
  const config = profileSchema.parse(profile ? JSON.parse(profile) : {})
  const commands: ProjectCommand[] = []
  for (const [group, names] of [
    ...Object.entries(config.groups ?? {}),
    ...Object.entries(groups)
  ]) {
    for (const name of names) {
      const script = name === 'format' && scripts['format:check'] ? 'format:check' : name
      if (
        !Object.hasOwn(scripts, script) ||
        name === 'format:check' ||
        Object.hasOwn(Object.prototype, name)
      ) {
        continue
      }
      const body = scripts[script]?.trim()
      if (!body || commands.some((c) => c.name === name || c.script === script)) {
        continue
      }
      const command: ProjectCommand = { name, script, body, group }
      if (/^(?:dev|preview)$/.test(name) && /(?:^|\s)vite(?:\s+preview)?$/.test(body)) {
        command.server = 'vite'
      }
      if (name === 'storybook' && /^storybook\s+dev(?:\s+(?:-p\s+|--port[= ])\d+)?$/.test(body)) {
        command.server = 'storybook'
      }
      if (
        name === 'format' &&
        !/^(?:prettier\s+--(?:check|list-different)|oxfmt\s+--check|biome\s+format)(?:\s+[\w./*{},"'!?@-]+)*$/.test(
          body
        )
      ) {
        command.blocked = '읽기 전용 format:check 스크립트가 필요합니다.'
      }
      if (qualityChecks.includes(name) && /\blefthook\b/.test(body)) {
        command.blocked = 'Lefthook은 설치 및 설정에 따라 커밋 시 실행될 수 있습니다.'
      }
      if (
        qualityChecks.includes(name) &&
        /(?:^|\s)--(?:write|fix|apply|update)\b|(?:^|\s)-w\b/.test(body)
      ) {
        command.blocked = '파일 변경 옵션이 있어 실행하지 않습니다.'
      }
      if (name === 'format' && /^prettier\s+--write(?:\s+["']?[\w./*{},@-]+["']?)+$/.test(body)) {
        command.prettierTargets = body
          .split(/\s+/)
          .slice(2)
          .map((target) => target.replace(/["']/g, ''))
        command.body = `prettier --check -- ${command.prettierTargets.join(' ')}`
        delete command.blocked
      }
      if (command.server) {
        command.host = config.server?.host ?? '127.0.0.1'
        command.startPort =
          command.server === 'storybook'
            ? (config.server?.storybook ?? 6006)
            : name === 'preview'
              ? (config.server?.preview ?? 4173)
              : (config.server?.dev ?? 5173)
      }
      const missing = await missingNodeEntry(root, body)
      if (missing) {
        command.blocked = `실행 파일 없음: ${missing}`
      }
      commands.push(command)
    }
  }
  const revision = createHash('sha256')
    .update(JSON.stringify([root, manifest, profile, await optional(root, '.npmrc'), commands]))
    .digest('hex')
  return { root, revision, commands }
}
