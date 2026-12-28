import { spawn } from 'node:child_process'

/** Holds a file open the way a scanner does, sharing nothing, until `afterMs` past `letGo`. */
export async function holdFileOnWindows(
  path: string
): Promise<{ letGo(afterMs: number): Promise<void> }> {
  const holder = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      "$f = [IO.File]::Open($env:HELD_FILE, 'Open', 'Read', 'None'); 'held'; $ms = [int][Console]::In.ReadLine(); Start-Sleep -Milliseconds $ms; $f.Close()"
    ],
    { env: { ...process.env, HELD_FILE: path }, windowsHide: true }
  )
  const closed = new Promise<void>((resolve) => holder.once('close', () => resolve()))
  await Promise.race([
    new Promise((resolve) => holder.stdout.once('data', resolve)),
    closed.then(() => {
      throw new Error(`Could not hold ${path}`)
    })
  ])
  return {
    letGo: (afterMs) => {
      holder.stdin.end(`${afterMs}\n`)
      return closed
    }
  }
}
