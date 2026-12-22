import {
  GiteaParams,
  type GiteaRequest
} from '../../shared/rpc-contract/source-control/gitea-params'
import { readTextOrFileFlag } from '../arguments/command-body-input'
import {
  getOptionalPositiveIntegerFlag,
  getOptionalStringFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'

type Operation = GiteaRequest['operation']

export async function parseGiteaRequest(
  operation: Operation,
  { flags, cwd }: Pick<HandlerContext, 'flags' | 'cwd'>
): Promise<GiteaRequest> {
  const required = (key: string) => getRequiredStringFlag(flags, key)
  const repo = required('repo')
  const comment = operation === 'pr comment' || operation === 'issue comment'
  const create = operation === 'pr create'
  const parsed = GiteaParams.safeParse({
    operation,
    repo,
    number: getOptionalPositiveIntegerFlag(flags, 'number'),
    state: getOptionalStringFlag(flags, 'state'),
    page: getOptionalPositiveIntegerFlag(flags, 'page'),
    limit: getOptionalPositiveIntegerFlag(flags, 'limit'),
    sha: operation === 'status' ? required('sha') : undefined,
    ...(create && { head: required('head'), base: required('base'), title: required('title') }),
    body: comment || create ? await readTextOrFileFlag(flags, cwd, 'body', comment) : undefined
  })
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new RuntimeClientError(
      'invalid_argument',
      `Invalid --${issue.path.join('.')}: ${issue.message}`
    )
  }
  return parsed.data
}

type GiteaItem = {
  number?: number
  title?: string
  html_url?: string
  body?: string
  state?: string
  sha?: string
  status?: string
  statuses?: { context: string; status?: string; state?: string; target_url?: string }[]
}

function formatItem(item: GiteaItem): string {
  return [item.number && `#${item.number}`, item.state, item.title, item.html_url]
    .filter(Boolean)
    .join('\t')
}

function formatResult(result: GiteaItem | GiteaItem[]): string {
  if (Array.isArray(result)) {
    return result.map(formatItem).join('\n') || 'No results.'
  }
  if (result.sha && result.status) {
    const rows = result.statuses?.map((check) =>
      [check.status ?? check.state, check.context, check.target_url].filter(Boolean).join('\t')
    )
    return [
      `${result.sha}\t${result.status}`,
      ...(rows?.length ? rows : ['No checks reported.'])
    ].join('\n')
  }
  return [formatItem(result), result.body].filter(Boolean).join('\n')
}

function handler(operation: Operation): CommandHandler {
  return async (context) => {
    const params = await parseGiteaRequest(operation, context)
    const response = await context.client.call<GiteaItem | GiteaItem[]>('gitea.request', params, {
      timeoutMs: 25000
    })
    printResult(response, context.json, formatResult)
  }
}

export const GITEA_HANDLERS = {
  'gitea pr list': handler('pr list'),
  'gitea pr view': handler('pr view'),
  'gitea pr create': handler('pr create'),
  'gitea pr comment': handler('pr comment'),
  'gitea pr checks': handler('pr checks'),
  'gitea issue list': handler('issue list'),
  'gitea issue view': handler('issue view'),
  'gitea issue comment': handler('issue comment'),
  'gitea status': handler('status')
} satisfies Record<`gitea ${Operation}`, CommandHandler>
