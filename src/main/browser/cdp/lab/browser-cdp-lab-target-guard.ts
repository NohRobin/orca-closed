import { isRecord } from '../../../../shared/agent-status/child-work/agent-status-child-work-value-guards'

type Send = (method: string, params: Record<string, unknown>) => Promise<unknown>
type Params = Record<string, unknown> | undefined

const CHANGED = '읽은 요소가 없어졌거나 다른 것으로 바뀌었습니다.'
const LEFT = '화면이 다른 주소로 이동하기 시작했습니다.'
const NOT_FOCUSED = '방금 채운 칸에 초점이 없습니다.'

const HOLDS_FOCUS = `function () {
  if (!this.contains(this.getRootNode().activeElement)) return false
  for (let node = this; ; ) {
    const root = node.getRootNode()
    if (node !== this && root.activeElement !== node) return false
    const view = root.defaultView
    const outer = root.host ?? view?.frameElement
    if (!outer) return view === view?.top
    node = outer
  }
}`

function labelOf(node: unknown): { id: number; label: string } | null {
  if (!isRecord(node) || typeof node.backendDOMNodeId !== 'number') {
    return null
  }
  const text = (value: unknown): unknown => (isRecord(value) ? value.value : undefined)
  return { id: node.backendDOMNodeId, label: JSON.stringify([text(node.role), text(node.name)]) }
}

function labelsIn(tree: unknown): { id: number; label: string }[] {
  const nodes = isRecord(tree) && Array.isArray(tree.nodes) ? tree.nodes : []
  return nodes.map(labelOf).filter((one) => one !== null)
}

/**
 * Holds each action to the element the agent read. agent-browser falls back to another element of
 * the same role and name when that one is gone, and never notices that it now says something else.
 */
export class BrowserCdpLabTargetGuard {
  /** The page may have acted, whether or not an answer came back. */
  sent = false
  refusal: string | null = null
  private readonly read = new Map<number, string>()
  private action = ''
  private target: number | undefined
  private filled: number | undefined
  private needsFilled = false
  private leaving = false

  begin(action: string, needsFilled = false): void {
    this.sent = false
    this.refusal = null
    this.leaving = false
    this.filled = action === 'press' ? this.target : undefined
    this.target = undefined
    this.action = action
    this.needsFilled = needsFilled
    if (action === 'snapshot') {
      this.read.clear()
    }
  }

  pageLeaving(): void {
    this.leaving = true
  }

  sawTree(tree: unknown): void {
    if (this.action === 'snapshot') {
      for (const { id, label } of labelsIn(tree)) {
        this.read.set(id, label)
      }
    }
  }

  /** Null lets the command go at once; a promise first settles whether it may. */
  check(method: string, params: Params, send: Send): Promise<string | null> | null {
    const acting = this.action === 'click' || this.action === 'fill'
    if (this.refusal) {
      return Promise.resolve(this.refusal)
    }
    if (acting && method === 'Accessibility.getFullAXTree') {
      return this.settle(async () => CHANGED)
    }
    if (acting && method === 'DOM.resolveNode' && this.target === undefined) {
      const id = params?.backendNodeId
      this.target = typeof id === 'number' ? id : undefined
      return this.settle(() => this.changed(send), this.action === 'fill')
    }
    if (method === 'Input.dispatchMouseEvent' && params?.type === 'mousePressed') {
      return this.settle(() => this.changed(send), true)
    }
    if (method === 'Input.dispatchKeyEvent' && params?.type !== 'keyUp') {
      return this.settle(async () => {
        const held = !this.needsFilled || (await this.holdsFocus(send))
        return held ? null : NOT_FOCUSED
      }, true)
    }
    if (method === 'Input.insertText') {
      return this.settle(async () => null, true)
    }
    return null
  }

  private async settle(check: () => Promise<string | null>, sends = false): Promise<string | null> {
    const refusal = await check().catch(() => CHANGED)
    // Read last: a page that left meanwhile would take the input on its next one.
    this.refusal = this.leaving ? LEFT : refusal
    if (sends && !this.refusal) {
      this.sent = true
    }
    return this.refusal
  }

  private async changed(send: Send): Promise<string | null> {
    const id = this.target
    const before = id === undefined ? undefined : this.read.get(id)
    // Without a name in the tree that was read, being the same node is all there is to compare.
    if (id === undefined || before === undefined) {
      return null
    }
    const tree = await send('Accessibility.getPartialAXTree', {
      backendNodeId: id,
      fetchRelatives: false
    })
    return labelsIn(tree).some((now) => now.id === id && now.label === before) ? null : CHANGED
  }

  private async holdsFocus(send: Send): Promise<boolean> {
    const resolved = await send('DOM.resolveNode', { backendNodeId: this.filled })
    const object = isRecord(resolved) && isRecord(resolved.object) ? resolved.object : null
    const answer = await send('Runtime.callFunctionOn', {
      objectId: object?.objectId,
      functionDeclaration: HOLDS_FOCUS,
      returnByValue: true
    })
    return isRecord(answer) && isRecord(answer.result) && answer.result.value === true
  }
}
