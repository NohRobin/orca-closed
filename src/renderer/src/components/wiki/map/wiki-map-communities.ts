type Weights = Map<number, number>[]

/** Moves each node to the neighboring group that raises modularity most, until none moves. */
function moveNodes(weights: Weights, degrees: readonly number[]): number[] {
  const total = degrees.reduce((sum, degree) => sum + degree, 0)
  const labels = weights.map((_, index) => index)
  const sums = [...degrees]
  for (let pass = 0; pass < 20; pass += 1) {
    let moved = false
    for (const [node, edges] of weights.entries()) {
      const own = labels[node]!
      const degree = degrees[node]!
      const votes = new Map<number, number>()
      for (const [other, weight] of edges) {
        const label = labels[other]!
        votes.set(label, (votes.get(label) ?? 0) + weight)
      }
      sums[own]! -= degree
      const gain = (label: number): number =>
        (votes.get(label) ?? 0) - (sums[label]! * degree) / total
      let best = own
      let bestGain = gain(own)
      for (const label of votes.keys()) {
        const next = gain(label)
        if (next > bestGain + 1e-9) {
          best = label
          bestGain = next
        }
      }
      sums[best]! += degree
      labels[node] = best
      moved ||= best !== own
    }
    if (!moved) {
      break
    }
  }
  return labels
}

/** Louvain grouping of an undirected graph. No randomness: the same links give the same groups. */
export function linkCommunities(neighbors: readonly (readonly number[])[]): number[] {
  let weights: Weights = neighbors.map((linked) => new Map(linked.map((other) => [other, 1])))
  let degrees = neighbors.map((linked) => linked.length)
  let labels = neighbors.map((_, index) => index)
  for (;;) {
    const moved = moveNodes(weights, degrees)
    const numbers = new Map([...new Set(moved)].map((label, index) => [label, index]))
    if (numbers.size === weights.length) {
      return labels
    }
    const groupOf = moved.map((label) => numbers.get(label)!)
    labels = labels.map((label) => groupOf[label]!)
    const merged: Weights = Array.from({ length: numbers.size }, () => new Map())
    const sums = Array.from({ length: numbers.size }, () => 0)
    for (const [node, edges] of weights.entries()) {
      const group = groupOf[node]!
      sums[group]! += degrees[node]!
      for (const [other, weight] of edges) {
        const target = groupOf[other]!
        if (target !== group) {
          merged[group]!.set(target, (merged[group]!.get(target) ?? 0) + weight)
        }
      }
    }
    weights = merged
    degrees = sums
  }
}
