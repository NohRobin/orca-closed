export type NativeAccountDisplay = string | null
export function sameNativeAccountDisplay(
  a: NativeAccountDisplay,
  b: NativeAccountDisplay
): boolean {
  return a === b
}
export function resolveNativeAccountDisplay(display: NativeAccountDisplay): string | null {
  return display
}
