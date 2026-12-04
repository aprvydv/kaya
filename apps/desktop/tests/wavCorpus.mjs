// Builds fixtures/wav/cases.tsv, the cross-implementation WAV parser corpus.
//
// Hand-written cases declare the expected outcome and are checked against the
// browser parser before being written. Fuzz cases are deterministic mutations of
// valid files whose expected outcome is whatever the browser parser returns, so the
// Rust test (crates/kaya-core/src/wav.rs) acts as a differential check.
//
// The chunk-count limit (1,024) is tested directly in wav.test.mjs and wav.rs to keep
// this corpus small.
//
// Regenerate after an intentional policy change:
//   cd apps/desktop && node --experimental-strip-types tests/wavCorpus.mjs --write
import { webcrypto } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { inspectWaveFile } from '../src/wav.ts'

globalThis.crypto ??= webcrypto

export const CORPUS_URL = new URL('../../../fixtures/wav/cases.tsv', import.meta.url)

const ascii = s => [...s].map(c => c.charCodeAt(0))
const u16 = n => [n & 0xff, (n >>> 8) & 0xff]
const u32 = n => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('')

/** A chunk with optional declared size override; odd bodies get a pad byte unless pad:false. */
function chunk(id, body = [], { size = body.length, pad = true } = {}) {
  return [...ascii(id), ...u32(size), ...body, ...(pad && body.length % 2 ? [0] : [])]
}
function fmtBody({ format = 1, channels = 1, rate = 44100, bits = 16,
  align = channels * bits / 8, byteRate = rate * align, ext } = {}) {
  return [...u16(format), ...u16(channels), ...u32(rate), ...u32(byteRate), ...u16(align), ...u16(bits),
    ...(ext ?? [])]
}
const fmt = (o, opts) => chunk('fmt ', fmtBody(o), opts)
const data = (n, opts) => chunk('data', new Array(n).fill(0).map((_, i) => (i * 37) & 0xff), opts)
function riff(chunks, { container = 'RIFF', form = 'WAVE', sizeDelta = 0, size } = {}) {
  const body = chunks.flat()
  return [...ascii(container), ...u32(size ?? (body.length + 4 + sizeDelta)), ...ascii(form), ...body]
}

function handCases() {
  const ok = (channels, bits, frames, dataOffset) => ({ channels, bits, frames, dataOffset })
  return [
    // Accepted
    ['pcm8-mono', riff([fmt({ bits: 8 }), data(5)]), ok(1, 8, 5, 44)],
    ['pcm16-stereo', riff([fmt({ channels: 2 }), data(8)]), ok(2, 16, 2, 44)],
    ['pcm24-stereo', riff([fmt({ channels: 2, bits: 24 }), data(12)]), ok(2, 24, 2, 44)],
    ['pcm32-mono', riff([fmt({ bits: 32 }), data(8)]), ok(1, 32, 2, 44)],
    ['float32-fmt16', riff([fmt({ format: 3, bits: 32 }), data(8)]), ok(1, 32, 2, 44)],
    ['float64-stereo', riff([fmt({ format: 3, bits: 64, channels: 2 }), data(32)]), ok(2, 64, 2, 44)],
    ['float32-fmt18-cbsize0', riff([fmt({ format: 3, bits: 32, ext: u16(0) }), data(4)]), ok(1, 32, 1, 46)],
    ['pcm16-fmt18-cbsize0', riff([fmt({ ext: u16(0) }), data(4)]), ok(1, 16, 2, 46)],
    ['empty-data', riff([fmt(), data(0)]), ok(1, 16, 0, 44)],
    ['odd-junk-before-fmt', riff([chunk('JUNK', [42]), fmt(), data(4)]), ok(1, 16, 2, 54)],
    ['list-after-data', riff([fmt(), data(4), chunk('LIST', ascii('INFOtest'))]), ok(1, 16, 2, 44)],
    ['empty-chunk-between', riff([fmt(), chunk('fact'), data(4)]), ok(1, 16, 2, 52)],
    ['odd-data-with-pad', riff([fmt({ bits: 8 }), data(3)]), ok(1, 8, 3, 44)],
    ['punctuated-chunk-id', riff([chunk('id3 ', [1, 2]), chunk('~ }!', []), fmt(), data(2)]), ok(1, 16, 1, 62)],
    ['max-channels', riff([fmt({ bits: 8, channels: 64 }), data(64)]), ok(64, 8, 1, 44)],
    ['max-sample-rate', riff([fmt({ rate: 768000 }), data(2)]), ok(1, 16, 1, 44)],
    // Header and container
    ['empty-file', [], 'TooShort'],
    ['eleven-bytes', riff([]).slice(0, 11), 'TooShort'],
    ['rifx', riff([fmt(), data(2)], { container: 'RIFX' }), 'UnsupportedContainer'],
    ['rf64', riff([fmt(), data(2)], { container: 'RF64' }), 'UnsupportedContainer'],
    ['bw64', riff([fmt(), data(2)], { container: 'BW64' }), 'UnsupportedContainer'],
    ['riff-avi', riff([fmt(), data(2)], { form: 'AVI ' }), 'NotWave'],
    ['form-aiff', riff([fmt(), data(2)], { container: 'FORM', form: 'AIFF' }), 'NotWave'],
    ['riff-size-plus-one', riff([fmt(), data(2)], { sizeDelta: 1 }), 'SizeMismatch'],
    ['riff-size-minus-one', riff([fmt(), data(2)], { sizeDelta: -1 }), 'SizeMismatch'],
    ['riff-size-max-u32', riff([fmt(), data(2)], { size: 0xffffffff }), 'SizeMismatch'],
    ['riff-size-overflow-to-len', riff([fmt(), data(2)], { size: 0xfffffff8 }), 'SizeMismatch'],
    // Chunk walk
    ['header-only', riff([]), 'MissingFormat'],
    ['trailing-partial-header', riff([fmt(), data(2), [1, 2, 3]]), 'TruncatedChunk'],
    ['chunk-size-past-end', riff([fmt(), data(2, { size: 100 })]), 'TruncatedChunk'],
    ['chunk-size-max-u32', riff([fmt(), data(2, { size: 0xffffffff })]), 'TruncatedChunk'],
    ['odd-final-chunk-missing-pad', riff([fmt({ bits: 8 }), data(3, { pad: false })]), 'TruncatedChunk'],
    ['truncated-fmt-body', riff([chunk('fmt ', fmtBody().slice(0, 10), { size: 16 })]), 'TruncatedChunk'],
    ['chunk-id-nul', riff([fmt(), [0, ...ascii('ata'), ...u32(2), 0, 0]]), 'InvalidChunkId'],
    ['chunk-id-high-bit', riff([chunk('JUNK'.slice(0, 3) + '\u0080'), fmt(), data(2)]), 'InvalidChunkId'],
    ['chunk-id-tab', riff([chunk('a\tbc'), fmt(), data(2)]), 'InvalidChunkId'],
    ['duplicate-fmt', riff([fmt(), fmt(), data(2)]), 'DuplicateChunk'],
    ['duplicate-fmt-after-data', riff([fmt(), data(2), fmt({ channels: 2 })]), 'DuplicateChunk'],
    ['duplicate-data', riff([fmt(), data(2), data(4)]), 'DuplicateChunk'],
    ['missing-fmt', riff([data(2)]), 'MissingFormat'],
    ['missing-data', riff([fmt()]), 'MissingData'],
    ['data-before-fmt', riff([data(2), fmt()]), 'ChunkOrder'],
    // Format chunk structure
    ['fmt-size-14', riff([chunk('fmt ', fmtBody().slice(0, 14)), data(2)]), 'InvalidFormat'],
    ['fmt-size-20-pcm', riff([fmt({ ext: [0, 0, 0, 0] }), data(2)]), 'InvalidFormat'],
    ['fmt-18-nonzero-cbsize', riff([fmt({ ext: u16(2) }), data(2)]), 'InvalidFormat'],
    ['extensible-40', riff([fmt({ format: 0xfffe, ext: [...u16(22), ...new Array(22).fill(0)] }), data(2)]), 'UnsupportedExtensible'],
    ['extensible-16', riff([fmt({ format: 0xfffe }), data(2)]), 'UnsupportedExtensible'],
    ['adpcm', riff([fmt({ format: 2, bits: 4, align: 256, byteRate: 11155 }), data(256)]), 'UnsupportedFormat'],
    ['alaw-fmt18', riff([fmt({ format: 6, bits: 8, ext: u16(0) }), data(2)]), 'UnsupportedFormat'],
    ['format-zero', riff([fmt({ format: 0 }), data(2)]), 'UnsupportedFormat'],
    ['pcm-12-bit', riff([fmt({ bits: 12, align: 2, byteRate: 88200 }), data(2)]), 'UnsupportedFormat'],
    ['pcm-zero-bit', riff([fmt({ bits: 0, align: 0, byteRate: 0 }), data(2)]), 'UnsupportedFormat'],
    ['float-16-bit', riff([fmt({ format: 3, bits: 16 }), data(2)]), 'UnsupportedFormat'],
    ['pcm-64-bit', riff([fmt({ bits: 64 }), data(8)]), 'UnsupportedFormat'],
    ['zero-channels', riff([fmt({ channels: 0, align: 2, byteRate: 88200 }), data(2)]), 'InvalidFormat'],
    ['too-many-channels', riff([fmt({ bits: 8, channels: 65 }), data(65)]), 'InvalidFormat'],
    ['zero-sample-rate', riff([fmt({ rate: 0, byteRate: 0 }), data(2)]), 'InvalidFormat'],
    ['sample-rate-above-limit', riff([fmt({ rate: 768001 }), data(2)]), 'InvalidFormat'],
    ['align-mismatch', riff([fmt({ channels: 2, align: 2, byteRate: 88200 }), data(4)]), 'InvalidFormat'],
    ['byte-rate-mismatch', riff([fmt({ byteRate: 88201 }), data(2)]), 'InvalidFormat'],
    // Data chunk
    ['partial-frame', riff([fmt({ channels: 2 }), data(6)]), 'InvalidDataSize'],
    ['partial-frame-24bit', riff([fmt({ bits: 24 }), data(4)]), 'InvalidDataSize'],
  ]
}

function mulberry32(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0)
  }
}
function fuzzCases(count) {
  const rand = mulberry32(13)
  const seeds = [
    riff([fmt(), data(6)]),
    riff([chunk('JUNK', [7]), fmt({ channels: 2, bits: 24 }), data(12)]),
    riff([fmt({ format: 3, bits: 32, ext: u16(0) }), data(8), chunk('LIST', ascii('INFO'))]),
    riff([fmt({ bits: 8 }), data(3)]),
  ]
  const edges = [0, 1, 2, 15, 16, 17, 18, 0x7fffffff, 0xfffffffe, 0xffffffff]
  const cases = [], seen = new Set()
  while (cases.length < count) {
    const b = [...seeds[rand() % seeds.length]]
    for (let m = 1 + rand() % 4; m > 0; m--) {
      const at = b.length ? rand() % b.length : 0
      switch (rand() % 6) {
        case 0: if (b.length) b[at] ^= 1 << (rand() % 8); break
        case 1: if (b.length) b[at] = [0x00, 0xff, 0x20, 0x7f][rand() % 4]; break
        case 2: if (at + 4 <= b.length) b.splice(at, 4, ...u32(edges[rand() % edges.length])); break
        case 3: b.length = at; break
        case 4: b.push(rand() & 0xff); break
        case 5: if (b.length >= 12) b.splice(12, 0, ...ascii('JUNK'), 1, 0, 0, 0, 0, 0); break
      }
    }
    if (b.length >= 8 && rand() % 2 === 0) b.splice(4, 4, ...u32(b.length - 8))
    const key = hex(b)
    if (seen.has(key)) continue
    seen.add(key)
    cases.push([`fuzz-${String(cases.length).padStart(3, '0')}`, b, null])
  }
  return cases
}

/** Serialises a parser outcome; must match describe() in crates/kaya-core/src/wav.rs. */
export async function describe(bytes) {
  try {
    const m = await inspectWaveFile(new Uint8Array(bytes).buffer)
    const chunks = m.chunks.map(c => `${hex(ascii(c.id))}@${c.offset}+${c.size}`).join(',')
    return ['OK', m.audioFormat, m.channels, m.sampleRate, m.bitDepth, m.frames,
      m.dataOffset, m.dataBytes, chunks, m.sha256].join('\t')
  } catch (e) {
    if (e?.name !== 'WavError') throw e
    return `ERR\t${e.code}`
  }
}

export async function buildCorpus() {
  const lines = [
    '# KAYA cross-implementation WAV parser corpus. Generated by apps/desktop/tests/wavCorpus.mjs; do not edit by hand.',
    '# name<TAB>file-hex<TAB>ERR<TAB>code | OK<TAB>format<TAB>channels<TAB>rate<TAB>bits<TAB>frames<TAB>dataOffset<TAB>dataBytes<TAB>chunks<TAB>sha256',
  ]
  for (const [name, bytes, expect] of [...handCases(), ...fuzzCases(120)]) {
    const actual = await describe(bytes)
    if (typeof expect === 'string' && actual !== `ERR\t${expect}`)
      throw new Error(`${name}: expected ${expect}, got ${actual.slice(0, 40)}`)
    if (expect && typeof expect === 'object') {
      const [tag, , channels, , bits, frames, dataOffset] = actual.split('\t')
      const got = { channels: +channels, bits: +bits, frames: +frames, dataOffset: +dataOffset }
      if (tag !== 'OK' || JSON.stringify(got) !== JSON.stringify(expect))
        throw new Error(`${name}: expected ${JSON.stringify(expect)}, got ${actual.slice(0, 60)}`)
    }
    lines.push(`${name}\t${hex(bytes)}\t${actual}`)
  }
  return lines.join('\n') + '\n'
}

if (process.argv.includes('--write')) {
  writeFileSync(CORPUS_URL, await buildCorpus())
  console.log(`wrote ${CORPUS_URL.pathname}`)
}
