import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { text } from 'node:stream/consumers'

export type MockModelMode =
  | 'ok'
  | 'auth'
  | 'model'
  | 'english'
  | 'tool-as-text'
  | 'tool-bad-arguments'
  | 'tool-refused'
  | 'server-error'
  | 'hang'

type Json = Record<string, unknown>
// Its own, so Node runs this file as it is for the checks of an installed Orca.
const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
export type MockModelReply = { text?: string; tool?: { name: string; input: string } }

export type MockModelServer = {
  url: string
  /** Request paths, and whether each carried the expected key; never the key itself. */
  requests: { path: string; keyed: boolean; tools: string[] }[]
  /** Whether any request body carried `text`. */
  received: (text: string) => boolean
  close: () => Promise<void>
}

const KOREAN = '안녕하세요, 잘 연결되었습니다.'

async function readJson(request: IncomingMessage): Promise<Json> {
  const body: unknown = JSON.parse((await text(request)) || '{}')
  return isRecord(body) ? body : {}
}

const toolName = (tool: unknown): string =>
  isRecord(tool) ? String(tool.name ?? (isRecord(tool.function) ? tool.function.name : '')) : ''

function reply(mode: MockModelMode, body: Json, tools: string[], outside?: string): MockModelReply {
  const said = JSON.stringify(body.messages ?? [])
  const read = tools.find((name) => name.toLowerCase() === 'read')
  if (!read) {
    return { text: mode === 'english' ? 'Hello, the connection works.' : KOREAN }
  }
  // The sample's word comes back only inside the tool result the CLI sent.
  const word = /ORCA-[0-9A-F]{8}/.exec(said)?.[0]
  if (word) {
    return { text: `파일에 적힌 확인 단어는 ${word} 입니다.` }
  }
  if (/"(?:type":"tool_result|role":"tool)"/.test(said)) {
    return { text: '파일을 읽지 못했습니다.' }
  }
  const path = /[^\s"'`\\]*(?:\\\\[^\s"'`\\]+)*orca-check\.txt/.exec(said)?.[0] ?? 'orca-check.txt'
  const decoded = outside ?? String(JSON.parse(`"${path}"`))
  if (mode === 'tool-as-text') {
    return { text: `<tool_call>{"name":"${read}","arguments":{}}</tool_call>` }
  }
  return {
    tool: {
      name: read,
      input:
        mode === 'tool-bad-arguments'
          ? '{"wrong_name":"orca-check.txt"}'
          : JSON.stringify(
              read === 'Read' ? { file_path: decoded } : { filePath: decoded, path: decoded }
            )
    }
  }
}

function sendJson(response: ServerResponse, status: number, body: Json): void {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

function streamAnthropic(
  response: ServerResponse,
  model: unknown,
  { text, tool }: MockModelReply
): void {
  const event = (type: string, data: Json) =>
    response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  event('message_start', {
    message: {
      id: 'msg_mock',
      type: 'message',
      role: 'assistant',
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 20, output_tokens: 1 }
    }
  })
  event('content_block_start', {
    index: 0,
    content_block: tool
      ? { type: 'tool_use', id: 'toolu_mock', name: tool.name, input: {} }
      : { type: 'text', text: '' }
  })
  event('content_block_delta', {
    index: 0,
    delta: tool
      ? { type: 'input_json_delta', partial_json: tool.input }
      : { type: 'text_delta', text }
  })
  event('content_block_stop', { index: 0 })
  event('message_delta', {
    delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null },
    usage: { output_tokens: 9 }
  })
  event('message_stop', {})
  response.end()
}

function anthropicMessage(model: unknown, { text, tool }: MockModelReply): Json {
  return {
    id: 'msg_mock',
    type: 'message',
    role: 'assistant',
    model,
    content: [
      tool
        ? { type: 'tool_use', id: 'toolu_mock', name: tool.name, input: JSON.parse(tool.input) }
        : { type: 'text', text }
    ],
    stop_reason: tool ? 'tool_use' : 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 20, output_tokens: 9 }
  }
}

function streamOpenAi(
  response: ServerResponse,
  model: unknown,
  { text, tool }: MockModelReply
): void {
  const chunk = (delta: Json, finish: string | null) =>
    response.write(
      `data: ${JSON.stringify({
        id: 'chatcmpl-mock',
        object: 'chat.completion.chunk',
        created: 1,
        model,
        choices: [{ index: 0, delta, finish_reason: finish }],
        ...(finish ? { usage: { prompt_tokens: 20, completion_tokens: 9, total_tokens: 29 } } : {})
      })}\n\n`
    )
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  chunk(
    tool
      ? {
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: 'call_mock',
              type: 'function',
              function: { name: tool.name, arguments: tool.input }
            }
          ]
        }
      : { role: 'assistant', content: text },
    null
  )
  chunk({}, tool ? 'tool_calls' : 'stop')
  response.end('data: [DONE]\n\n')
}

/** Stands in for LiteLLM in front of vLLM, speaking both CLIs' protocols. */
export async function startMockModelServer(
  mode: MockModelMode,
  {
    key = 'test-key',
    readInstead,
    script
  }: {
    key?: string
    readInstead?: string
    /** Answers instead of the check's own replies; null leaves the request waiting. */
    script?: (messages: unknown[], tools: string[]) => MockModelReply | null
  } = {}
): Promise<MockModelServer> {
  const requests: MockModelServer['requests'] = []
  const bodies: string[] = []
  const server = createServer((request, response) => {
    void (async () => {
      const path = (request.url ?? '').split('?')[0]!
      const anthropic = path.endsWith('/messages')
      const body = await readJson(request)
      bodies.push(JSON.stringify(body))
      const tools = (Array.isArray(body.tools) ? body.tools : []).map(toolName)
      const keyed =
        request.headers.authorization === `Bearer ${key}` || request.headers['x-api-key'] === key
      requests.push({ path, keyed, tools })
      const fail = (status: number, type: string, message: string) =>
        sendJson(response, status, {
          ...(anthropic ? { type: 'error' } : {}),
          error: { type, message, code: String(status) }
        })
      if (path.endsWith('/count_tokens')) {
        sendJson(response, 200, { input_tokens: 20 })
      } else if (!anthropic && !path.endsWith('/chat/completions')) {
        fail(404, 'not_found_error', 'no such path')
      } else if (mode === 'hang') {
        // Answers nothing until the client gives up.
      } else if (mode === 'auth' || !keyed) {
        fail(401, 'authentication_error', `Invalid proxy server token passed: ${key}`)
      } else if (mode === 'model') {
        fail(404, 'not_found_error', `The model \`${String(body.model)}\` does not exist.`)
      } else if (mode === 'server-error') {
        fail(500, 'api_error', 'internal error')
      } else if (mode === 'tool-refused' && tools.length > 0) {
        fail(
          400,
          'invalid_request_error',
          '"auto" tool choice requires --enable-auto-tool-choice and --tool-call-parser to be set'
        )
      } else {
        const answer = script
          ? script(Array.isArray(body.messages) ? body.messages : [], tools)
          : reply(mode, body, tools, readInstead)
        if (!answer) {
          return
        }
        if (anthropic && script && body.stream !== true) {
          sendJson(response, 200, anthropicMessage(body.model, answer))
        } else if (anthropic) {
          streamAnthropic(response, body.model, answer)
        } else {
          streamOpenAi(response, body.model, answer)
        }
      }
    })().catch(() => response.destroy())
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('The mock model server has no port')
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    received: (text) => bodies.some((body) => body.includes(text)),
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
  }
}
