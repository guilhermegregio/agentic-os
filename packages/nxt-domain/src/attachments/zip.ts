/**
 * Leitor de zip mínimo, em memória, para o xlsx: lê o diretório central, confere os
 * limites declarados ANTES de descompactar e descompacta sob demanda com teto de saída
 * (`maxOutputLength`), para que um zip bomb pare no meio. Só stored (0) e deflate (8).
 * Nada vai para disco; nomes de entrada são só chaves de um Map.
 */
import { crc32, inflateRawSync } from 'node:zlib'
import { ATTACHMENT_LIMITS, corrupt, dangerous } from './errors.js'

type Entry = {
  name: string
  method: number
  flags: number
  crc: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
}

export type ZipLimits = { maxUncompressedBytes: number; maxEntries: number }

const SIG_EOCD = 0x06054b50
const SIG_CENTRAL = 0x02014b50
const SIG_LOCAL = 0x04034b50
const MAX_EOCD_SCAN = 22 + 0xffff

export class ZipReader {
  private readonly entries = new Map<string, Entry>()
  private readonly view: DataView
  private readonly cache = new Map<string, Uint8Array>()
  private inflated = 0

  constructor(
    private readonly bytes: Uint8Array,
    private readonly limits: ZipLimits = ATTACHMENT_LIMITS.xlsx,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.readCentralDirectory()
  }

  names(): string[] {
    return [...this.entries.keys()]
  }

  has(name: string): boolean {
    return this.entries.has(name)
  }

  /** Conteúdo descompactado; `undefined` se a entrada não existe. */
  read(name: string): Uint8Array | undefined {
    const e = this.entries.get(name)
    if (!e) return undefined
    const cached = this.cache.get(name)
    if (cached) return cached
    const data = this.rawData(e)
    let out: Uint8Array
    if (e.method === 0) {
      if (e.compressedSize !== e.uncompressedSize) throw corrupt()
      out = data
    } else {
      try {
        // teto = tamanho declarado: se descompactar mais que isso, é mentira (ou bomba)
        out = inflateRawSync(data, { maxOutputLength: Math.max(1, e.uncompressedSize) })
      } catch (err) {
        if ((err as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE') throw dangerous('descompactada passa do tamanho declarado')
        throw corrupt()
      }
    }
    if (out.length !== e.uncompressedSize) throw corrupt()
    this.inflated += out.length
    if (this.inflated > this.limits.maxUncompressedBytes) throw dangerous('descompactada passa de 60 MB')
    if (crc32(out) >>> 0 !== e.crc) throw corrupt()
    this.cache.set(name, out)
    return out
  }

  private u16(off: number): number {
    if (off < 0 || off + 2 > this.bytes.length) throw corrupt()
    return this.view.getUint16(off, true)
  }

  private u32(off: number): number {
    if (off < 0 || off + 4 > this.bytes.length) throw corrupt()
    return this.view.getUint32(off, true)
  }

  private findEocd(): number {
    const min = Math.max(0, this.bytes.length - MAX_EOCD_SCAN)
    for (let i = this.bytes.length - 22; i >= min; i--) {
      if (this.view.getUint32(i, true) === SIG_EOCD) return i
    }
    throw corrupt()
  }

  private readCentralDirectory(): void {
    if (this.bytes.length < 22) throw corrupt()
    const eocd = this.findEocd()
    const disk = this.u16(eocd + 4)
    const cdDisk = this.u16(eocd + 6)
    const countThisDisk = this.u16(eocd + 8)
    const count = this.u16(eocd + 10)
    const cdSize = this.u32(eocd + 12)
    const cdOffset = this.u32(eocd + 16)
    // zip64 e multi-volume não existem num xlsx de até 10 MB
    if (disk !== 0 || cdDisk !== 0 || countThisDisk !== count) throw corrupt()
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw corrupt()
    if (count > this.limits.maxEntries) throw dangerous(`mais de ${this.limits.maxEntries} arquivos internos`)
    if (cdOffset + cdSize > eocd) throw corrupt()

    let off = cdOffset
    let declared = 0
    for (let i = 0; i < count; i++) {
      if (this.u32(off) !== SIG_CENTRAL) throw corrupt()
      const flags = this.u16(off + 8)
      const method = this.u16(off + 10)
      const crc = this.u32(off + 16)
      const compressedSize = this.u32(off + 20)
      const uncompressedSize = this.u32(off + 24)
      const nameLen = this.u16(off + 28)
      const extraLen = this.u16(off + 30)
      const commentLen = this.u16(off + 32)
      const localHeaderOffset = this.u32(off + 42)
      const nameStart = off + 46
      if (nameStart + nameLen > this.bytes.length) throw corrupt()
      const name = new TextDecoder('utf-8').decode(this.bytes.subarray(nameStart, nameStart + nameLen))
      off = nameStart + nameLen + extraLen + commentLen

      if (flags & 0x1) throw corrupt() // criptografado
      if (method !== 0 && method !== 8) throw corrupt()
      if (this.entries.has(name)) throw corrupt()
      declared += uncompressedSize
      if (declared > this.limits.maxUncompressedBytes) throw dangerous('descompactada passa de 60 MB')
      this.entries.set(name, { name, method, flags, crc, compressedSize, uncompressedSize, localHeaderOffset })
    }
    if (off > eocd) throw corrupt()
  }

  private rawData(e: Entry): Uint8Array {
    const off = e.localHeaderOffset
    if (this.u32(off) !== SIG_LOCAL) throw corrupt()
    const start = off + 30 + this.u16(off + 26) + this.u16(off + 28)
    const end = start + e.compressedSize
    if (end > this.bytes.length) throw corrupt()
    return this.bytes.subarray(start, end)
  }
}
