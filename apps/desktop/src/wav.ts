/**
 * Strict browser-side RIFF/WAVE inspector.
 *
 * Behaviour must stay identical to crates/kaya-core/src/wav.rs: both are checked
 * against the shared corpus in fixtures/wav/cases.tsv. See docs/WAV_PARSING.md
 * for the policy (duplicate, unknown and malformed chunks, sanity limits).
 */
export type WavErrorCode =
  | 'TooShort' | 'UnsupportedContainer' | 'NotWave' | 'SizeMismatch'
  | 'TruncatedChunk' | 'InvalidChunkId' | 'TooManyChunks' | 'DuplicateChunk'
  | 'MissingFormat' | 'MissingData' | 'ChunkOrder'
  | 'InvalidFormat' | 'UnsupportedExtensible' | 'UnsupportedFormat' | 'InvalidDataSize'

const MESSAGES: Record<WavErrorCode, string> = {
  TooShort: 'WAV header is incomplete',
  UnsupportedContainer: 'RF64, BW64 and big-endian RIFX files are not supported yet',
  NotWave: 'Only classic RIFF/WAVE files are supported',
  SizeMismatch: 'RIFF size does not match the file length',
  TruncatedChunk: 'Truncated WAV chunk',
  InvalidChunkId: 'Invalid WAV chunk identifier (file is corrupt or misaligned)',
  TooManyChunks: 'WAV file has too many chunks',
  DuplicateChunk: 'WAV file has more than one format or data chunk',
  MissingFormat: 'WAV format chunk is missing',
  MissingData: 'WAV data chunk is missing',
  ChunkOrder: 'WAV data chunk appears before the format chunk',
  InvalidFormat: 'Inconsistent WAV format fields',
  UnsupportedExtensible: 'WAVE_FORMAT_EXTENSIBLE files are not supported yet',
  UnsupportedFormat: 'Unsupported WAV audio format',
  InvalidDataSize: 'Incomplete audio frame in WAV data chunk',
}

export class WavError extends Error {
  readonly code: WavErrorCode
  constructor(code: WavErrorCode) {
    super(MESSAGES[code])
    this.name = 'WavError'
    this.code = code
  }
}

/** Upper bounds shared with the Rust parser. */
export const WAV_LIMITS = { maxChunks: 1024, maxChannels: 64, maxSampleRate: 768_000 } as const

export type WavChunk = { id: string; offset: number; size: number }
export type WavMetadata = {
  container: string; codec: string; audioFormat: number; channels: number; sampleRate: number;
  bitDepth: number; frames: number; duration: number; dataBytes: number;
  dataOffset: number; chunks: WavChunk[]; sha256: string
}
export type WavLayout = Omit<WavMetadata, 'sha256' | 'duration' | 'container' | 'codec'>

function hex(bytes: Uint8Array) { return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('') }
const FMT = 'fmt ', DATA = 'data'

/** Synchronous structural parse (no hashing). Throws WavError. */
export function parseWaveLayout(bytes: ArrayBuffer): WavLayout {
  const view = new DataView(bytes)
  const data = new Uint8Array(bytes)
  if (bytes.byteLength < 12) throw new WavError('TooShort')
  const fourcc = (at: number) => String.fromCharCode(data[at], data[at + 1], data[at + 2], data[at + 3])
  const container = fourcc(0)
  if (container === 'RIFX' || container === 'RF64' || container === 'BW64') throw new WavError('UnsupportedContainer')
  if (container !== 'RIFF' || fourcc(8) !== 'WAVE') throw new WavError('NotWave')
  const end = view.getUint32(4, true) + 8
  if (end !== bytes.byteLength) throw new WavError('SizeMismatch')

  const chunks: WavChunk[] = []
  let fmt: WavChunk | undefined
  let audio: WavChunk | undefined
  for (let p = 12; p < end;) {
    if (end - p < 8) throw new WavError('TruncatedChunk')
    for (let i = 0; i < 4; i++) if (data[p + i] < 0x20 || data[p + i] > 0x7e) throw new WavError('InvalidChunkId')
    if (chunks.length >= WAV_LIMITS.maxChunks) throw new WavError('TooManyChunks')
    const id = fourcc(p), size = view.getUint32(p + 4, true), start = p + 8
    const padded = start + size + (size % 2)
    if (padded > end) throw new WavError('TruncatedChunk')
    const chunk = { id, offset: start, size }
    chunks.push(chunk)
    if (id === FMT) { if (fmt) throw new WavError('DuplicateChunk'); fmt = chunk }
    if (id === DATA) { if (audio) throw new WavError('DuplicateChunk'); audio = chunk }
    p = padded
  }
  if (!fmt) throw new WavError('MissingFormat')
  if (!audio) throw new WavError('MissingData')
  if (audio.offset < fmt.offset) throw new WavError('ChunkOrder')

  const f = fmt.offset
  if (fmt.size < 16) throw new WavError('InvalidFormat')
  const audioFormat = view.getUint16(f, true)
  if (audioFormat === 0xfffe) throw new WavError('UnsupportedExtensible')
  if (audioFormat !== 1 && audioFormat !== 3) throw new WavError('UnsupportedFormat')
  // Plain PCM/float format chunks are 16 bytes, or 18 with a zero cbSize extension.
  if (fmt.size !== 16 && fmt.size !== 18) throw new WavError('InvalidFormat')
  if (fmt.size === 18 && view.getUint16(f + 16, true) !== 0) throw new WavError('InvalidFormat')
  const channels = view.getUint16(f + 2, true)
  const sampleRate = view.getUint32(f + 4, true)
  const byteRate = view.getUint32(f + 8, true)
  const align = view.getUint16(f + 12, true)
  const bitDepth = view.getUint16(f + 14, true)
  const integer = audioFormat === 1 && [8, 16, 24, 32].includes(bitDepth)
  const floating = audioFormat === 3 && [32, 64].includes(bitDepth)
  if (!integer && !floating) throw new WavError('UnsupportedFormat')
  if (channels === 0 || channels > WAV_LIMITS.maxChannels ||
      sampleRate === 0 || sampleRate > WAV_LIMITS.maxSampleRate) throw new WavError('InvalidFormat')
  if (align !== channels * (bitDepth / 8) || byteRate !== sampleRate * align) throw new WavError('InvalidFormat')
  if (audio.size % align !== 0) throw new WavError('InvalidDataSize')
  return {
    audioFormat, channels, sampleRate, bitDepth, frames: audio.size / align,
    dataBytes: audio.size, dataOffset: audio.offset, chunks,
  }
}

export async function inspectWaveFile(bytes: ArrayBuffer): Promise<WavMetadata> {
  const layout = parseWaveLayout(bytes)
  const sha256 = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
  return {
    ...layout, container: 'RIFF / WAVE',
    codec: layout.audioFormat === 3 ? 'IEEE float' : 'PCM integer',
    duration: layout.frames / layout.sampleRate, sha256,
  }
}
