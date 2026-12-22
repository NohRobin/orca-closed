export function isAcceptedHookTranscriptPath(path: string): boolean {
  return path.toLowerCase().endsWith('.jsonl')
}
