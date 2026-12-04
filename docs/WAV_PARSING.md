# WAV parsing policy

KAYA has two WAV inspectors: `crates/kaya-core/src/wav.rs` (Rust) and `apps/desktop/src/wav.ts` (browser). They must accept and reject exactly the same files, with the same error code, so evidence never depends on which engine read it.

## Accepted

- Classic little-endian `RIFF` … `WAVE` files whose RIFF size field plus 8 equals the file length exactly.
- Integer PCM (format tag 1) at 8, 16, 24 or 32 bits, and IEEE float (format tag 3) at 32 or 64 bits.
- A plain format chunk: 16 bytes, or 18 bytes with a zero `cbSize` extension.
- 1–64 channels, 1–768,000 Hz, `blockAlign = channels × bytes per sample`, `byteRate = sampleRate × blockAlign`.
- A data chunk whose size is a whole number of frames (zero frames is allowed).

## Rejected, in check order

| Code | Rule |
|---|---|
| `TooShort` | Fewer than 12 bytes |
| `UnsupportedContainer` | `RIFX`, `RF64` or `BW64` container (not yet supported) |
| `NotWave` | Not `RIFF` … `WAVE` |
| `SizeMismatch` | RIFF size + 8 ≠ file length (truncated files and trailing bytes both fail) |
| `TruncatedChunk` | Fewer than 8 bytes left for a chunk header, or a chunk body (plus its pad byte when the size is odd) runs past the end |
| `InvalidChunkId` | A chunk ID byte outside printable ASCII (0x20–0x7E); this usually means the chunk walk is misaligned or the file is corrupt |
| `TooManyChunks` | More than 1,024 top-level chunks |
| `DuplicateChunk` | A second `fmt ` or `data` chunk anywhere in the file |
| `MissingFormat` / `MissingData` | No `fmt ` / `data` chunk |
| `ChunkOrder` | `data` appears before `fmt ` |
| `InvalidFormat` | Format chunk shorter than 16 bytes, an unexpected size or non-zero `cbSize` for PCM/float, or channels, sample rate, block align or byte rate outside the rules above |
| `UnsupportedExtensible` | `WAVE_FORMAT_EXTENSIBLE` (0xFFFE), rejected before its extension is read |
| `UnsupportedFormat` | Any other format tag, or a bit depth not listed above |
| `InvalidDataSize` | Data chunk is not a whole number of frames |

## Unknown chunks and metadata

Any other chunk with a valid ID and in-bounds size (`LIST`, `bext`, `JUNK`, `fact`, `id3 `, …) is skipped without being interpreted. Every top-level chunk, known or not, is reported in file order (`chunks`: ID, body offset, size) so inspectors can see exactly what the file contains. Neither parser ever modifies the source bytes.

## Keeping the parsers identical

`fixtures/wav/cases.tsv` is the shared corpus. It holds hand-written boundary, overflow and odd-padding cases with declared outcomes, plus deterministic mutation-fuzz cases. (The 1,024-chunk limit is tested directly in each suite to keep the corpus small.) Both test suites check every case:

- `apps/desktop/tests/wavParity.test.mjs` checks every case, checks that the corpus is up to date with its generator, and runs 20,000 extra in-process mutations.
- `crates/kaya-core/src/wav.rs` checks every case (`matches_shared_corpus`) and runs 20,000 in-process mutations (`fuzz_mutations_never_panic_and_keep_invariants`).

After an intentional policy change, update both parsers and regenerate the corpus:

```bash
cd apps/desktop
node --experimental-strip-types tests/wavCorpus.mjs --write
```
