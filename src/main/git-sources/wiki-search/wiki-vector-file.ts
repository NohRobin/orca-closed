// One wiki's section vectors, appended as they come so an interrupted indexing goes on where it
// stopped. Layout: a 64-byte header (magic, model key, vector size), then hash + vector records.
// A section is named by the hash of its text; the text itself is not written.
import { createHash } from 'node:crypto'
import { appendFile, mkdir, readFile, rename, rm, truncate, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { isENOENT } from '../../filesystem/local-file-io/filesystem-path-containment'

const MAGIC = Buffer.from('ORCAWV1\n', 'latin1')
const KEY_BYTES = 32
const HEADER_BYTES = 64
const FLOAT_BYTES = 4

export type WikiVector = Float32Array<ArrayBuffer>
/** `hash` is the hex SHA-256 of what was embedded. */
export type WikiVectorEntry = { hash: string; vector: WikiVector }

const isUnit = (vector: WikiVector): boolean =>
  Math.abs(vector.reduce((sum, value) => sum + value * value, 0) - 1) < 0.01

export class WikiVectorFile {
  private constructor(
    private readonly path: string,
    private readonly key: Buffer,
    private vectors: Map<string, WikiVector>,
    private dimensions: number
  ) {}

  /** What's on disk for this model; another model's vectors are left out, then overwritten. */
  static async open(path: string, model: string): Promise<WikiVectorFile> {
    const key = createHash('sha256').update(model).digest()
    const file = new WikiVectorFile(path, key, new Map(), 0)
    let bytes: Buffer
    try {
      bytes = await readFile(path)
    } catch (error) {
      if (isENOENT(error)) {
        return file
      }
      throw error
    }
    const known =
      bytes.length >= HEADER_BYTES &&
      bytes.subarray(0, MAGIC.length).equals(MAGIC) &&
      bytes.subarray(MAGIC.length, MAGIC.length + KEY_BYTES).equals(key)
    const dimensions = known ? bytes.readUInt32LE(MAGIC.length + KEY_BYTES) : 0
    if (dimensions === 0) {
      return file
    }
    const recordBytes = KEY_BYTES + dimensions * FLOAT_BYTES
    const records = Math.floor((bytes.length - HEADER_BYTES) / recordBytes)
    for (let index = 0; index < records; index += 1) {
      const at = HEADER_BYTES + index * recordBytes
      const vector = new Float32Array(dimensions)
      new Uint8Array(vector.buffer).set(bytes.subarray(at + KEY_BYTES, at + recordBytes))
      // A crash of the whole computer can leave a record's space unwritten.
      if (isUnit(vector)) {
        file.vectors.set(bytes.toString('hex', at, at + KEY_BYTES), vector)
      }
    }
    file.dimensions = dimensions
    const whole = HEADER_BYTES + records * recordBytes
    if (whole !== bytes.length) {
      await truncate(path, whole)
    }
    return file
  }

  get(hash: string): WikiVector | undefined {
    return this.vectors.get(hash)
  }

  /** False, with nothing written, when the vectors have another size than those kept. */
  async append(entries: readonly WikiVectorEntry[]): Promise<boolean> {
    const size = entries[0]!.vector.length
    if (this.dimensions === 0) {
      this.dimensions = size
      await this.rewrite(entries)
    } else if (this.dimensions === size) {
      await appendFile(this.path, this.records(entries))
    } else {
      return false
    }
    for (const { hash, vector } of entries) {
      this.vectors.set(hash, vector)
    }
    return true
  }

  /** Drops what no page holds any more. */
  async keepOnly(hashes: ReadonlySet<string>): Promise<void> {
    const kept = [...this.vectors].filter(([hash]) => hashes.has(hash))
    if (kept.length < this.vectors.size) {
      await this.rewrite(kept.map(([hash, vector]) => ({ hash, vector })))
      this.vectors = new Map(kept)
    }
  }

  private records(entries: readonly WikiVectorEntry[]): Buffer {
    return Buffer.concat(
      entries.flatMap(({ hash, vector }) => [Buffer.from(hash, 'hex'), Buffer.from(vector.buffer)])
    )
  }

  private async rewrite(entries: readonly WikiVectorEntry[]): Promise<void> {
    const header = Buffer.alloc(HEADER_BYTES)
    MAGIC.copy(header)
    this.key.copy(header, MAGIC.length)
    header.writeUInt32LE(this.dimensions, MAGIC.length + KEY_BYTES)
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 })
    const temporary = `${this.path}.tmp`
    try {
      await writeFile(temporary, Buffer.concat([header, this.records(entries)]), { mode: 0o600 })
      await rename(temporary, this.path)
    } finally {
      await rm(temporary, { force: true }).catch(() => undefined)
    }
  }
}
