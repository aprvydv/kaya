import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildCorpus, describe, CORPUS_URL } from './wavCorpus.mjs'
import { WavError, parseWaveLayout } from '../src/wav.ts'

const corpus = readFileSync(CORPUS_URL, 'utf8')
const cases = corpus.split('\n').filter(l => l && !l.startsWith('#')).map(l => {
  const [name, bytes, ...expected] = l.split('\t')
  return { name, bytes: Uint8Array.from(bytes.match(/../g) ?? [], h => parseInt(h, 16)), expected: expected.join('\t') }
})

test('shared corpus is up to date with wavCorpus.mjs (run it with --write after policy changes)', async () => {
  assert.equal(await buildCorpus(), corpus)
})

test('browser parser matches every shared corpus case', async () => {
  assert.ok(cases.length > 100)
  for (const c of cases) assert.equal(await describe(c.bytes), c.expected, c.name)
})

test('every rejection is a typed WavError with a readable message', () => {
  for (const c of cases.filter(c => c.expected.startsWith('ERR'))) {
    assert.throws(() => parseWaveLayout(c.bytes.buffer), e => e instanceof WavError &&
      e.code === c.expected.split('\t')[1] && e.message.length > 10, c.name)
  }
})

test('mutation fuzz: no unexpected exceptions, accepted files satisfy invariants', () => {
  let seed = 0x9e3779b9
  const rand = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0 }
  const seeds = cases.filter(c => c.expected.startsWith('OK') && c.bytes.length < 200).map(c => c.bytes)
  for (let n = 0; n < 20000; n++) {
    const b = Array.from(seeds[rand() % seeds.length])
    for (let m = 1 + rand() % 4; m > 0; m--) {
      const at = b.length ? rand() % b.length : 0
      switch (rand() % 5) {
        case 0: if (b.length) b[at] ^= 1 << (rand() % 8); break
        case 1: if (at + 4 <= b.length) b.splice(at, 4, rand() & 0xff, 0xff, 0xff, rand() % 2 ? 0xff : 0x7f); break
        case 2: b.length = at; break
        case 3: b.push(rand() & 0xff); break
        case 4: if (b.length >= 12) b.splice(12, 0, 74, 85, 78, 75, 1, 0, 0, 0, 0, 0); break
      }
    }
    const bytes = Uint8Array.from(b)
    if (bytes.length >= 8 && rand() % 2) new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true)
    try {
      const l = parseWaveLayout(bytes.buffer)
      assert.ok(l.dataOffset + l.dataBytes <= bytes.length)
      assert.equal(l.frames * l.channels * l.bitDepth / 8, l.dataBytes)
      assert.ok(l.chunks.every(c => c.offset + c.size <= bytes.length))
    } catch (e) {
      if (!(e instanceof WavError)) throw e
    }
  }
})
