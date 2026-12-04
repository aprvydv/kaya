//! Strict, read-only inspection of classic little-endian RIFF/WAVE files.
//! Exact source bytes remain owned by the caller; only metadata and SHA-256 are returned.
//!
//! Behaviour must stay identical to apps/desktop/src/wav.ts: both are checked against
//! the shared corpus in fixtures/wav/cases.tsv. See docs/WAV_PARSING.md for the policy.
use sha2::{Digest, Sha256};

/// Error codes. The variant names are the shared codes used by the browser parser
/// and the cross-implementation corpus, so do not rename them independently.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WavError {
    TooShort,
    UnsupportedContainer,
    NotWave,
    SizeMismatch,
    TruncatedChunk,
    InvalidChunkId,
    TooManyChunks,
    DuplicateChunk,
    MissingFormat,
    MissingData,
    ChunkOrder,
    InvalidFormat,
    UnsupportedExtensible,
    UnsupportedFormat,
    InvalidDataSize,
}

/// Upper bounds shared with the browser parser.
pub const MAX_CHUNKS: usize = 1024;
pub const MAX_CHANNELS: u16 = 64;
pub const MAX_SAMPLE_RATE: u32 = 768_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WavChunk {
    pub id: [u8; 4],
    /// Offset of the chunk body (after the 8-byte header).
    pub offset: usize,
    pub size: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WavInfo {
    pub audio_format: u16,
    pub channels: u16,
    pub sample_rate: u32,
    pub byte_rate: u32,
    pub block_align: u16,
    pub bits_per_sample: u16,
    pub frames: u64,
    pub data_bytes: usize,
    pub data_offset: usize,
    /// Every top-level chunk in file order, including unknown ones that were skipped.
    pub chunks: Vec<WavChunk>,
    pub source_sha256: String,
}
impl WavInfo {
    pub fn duration_seconds(&self) -> f64 {
        self.frames as f64 / self.sample_rate as f64
    }
}
fn u16le(b: &[u8], n: usize) -> Option<u16> {
    Some(u16::from_le_bytes(
        b.get(n..n.checked_add(2)?)?.try_into().ok()?,
    ))
}
fn u32le(b: &[u8], n: usize) -> Option<u32> {
    Some(u32::from_le_bytes(
        b.get(n..n.checked_add(4)?)?.try_into().ok()?,
    ))
}

/// Accepts RIFF/WAVE PCM integer (8/16/24/32) or IEEE float (32/64) with a plain
/// 16-byte (or 18-byte, zero-extension) format chunk. Rejects RF64/BW64/RIFX,
/// WAVE_FORMAT_EXTENSIBLE, compressed encodings, duplicate format/data chunks,
/// data before format, trailing bytes beyond the RIFF declared end, and values
/// outside the sanity limits above. Unknown chunks are skipped but listed.
pub fn inspect_wav(bytes: &[u8]) -> Result<WavInfo, WavError> {
    if bytes.len() < 12 {
        return Err(WavError::TooShort);
    }
    match &bytes[0..4] {
        b"RIFX" | b"RF64" | b"BW64" => return Err(WavError::UnsupportedContainer),
        b"RIFF" if &bytes[8..12] == b"WAVE" => {}
        _ => return Err(WavError::NotWave),
    }
    let end = u32le(bytes, 4).ok_or(WavError::TooShort)? as u64 + 8;
    if end != bytes.len() as u64 {
        return Err(WavError::SizeMismatch);
    }
    let end = bytes.len();

    let mut chunks: Vec<WavChunk> = Vec::new();
    let (mut fmt, mut data): (Option<usize>, Option<usize>) = (None, None);
    let mut pos = 12usize;
    while pos < end {
        if end - pos < 8 {
            return Err(WavError::TruncatedChunk);
        }
        let id: [u8; 4] = bytes[pos..pos + 4]
            .try_into()
            .map_err(|_| WavError::TruncatedChunk)?;
        if id.iter().any(|c| !(0x20..=0x7e).contains(c)) {
            return Err(WavError::InvalidChunkId);
        }
        if chunks.len() >= MAX_CHUNKS {
            return Err(WavError::TooManyChunks);
        }
        let size = u32le(bytes, pos + 4).ok_or(WavError::TruncatedChunk)? as u64;
        let start = pos + 8;
        let padded = start as u64 + size + (size & 1);
        if padded > end as u64 {
            return Err(WavError::TruncatedChunk);
        }
        let index = chunks.len();
        match &id {
            b"fmt " => {
                if fmt.is_some() {
                    return Err(WavError::DuplicateChunk);
                }
                fmt = Some(index)
            }
            b"data" => {
                if data.is_some() {
                    return Err(WavError::DuplicateChunk);
                }
                data = Some(index)
            }
            _ => {}
        }
        chunks.push(WavChunk {
            id,
            offset: start,
            size: size as usize,
        });
        pos = padded as usize;
    }
    let fmt = chunks[fmt.ok_or(WavError::MissingFormat)?].clone();
    let data = chunks[data.ok_or(WavError::MissingData)?].clone();
    if data.offset < fmt.offset {
        return Err(WavError::ChunkOrder);
    }

    let f = fmt.offset;
    let field16 = |n: usize| u16le(bytes, f + n).ok_or(WavError::InvalidFormat);
    let field32 = |n: usize| u32le(bytes, f + n).ok_or(WavError::InvalidFormat);
    if fmt.size < 16 {
        return Err(WavError::InvalidFormat);
    }
    let format = field16(0)?;
    if format == 0xFFFE {
        return Err(WavError::UnsupportedExtensible);
    }
    if format != 1 && format != 3 {
        return Err(WavError::UnsupportedFormat);
    }
    // Plain PCM/float format chunks are 16 bytes, or 18 with a zero cbSize extension.
    if fmt.size != 16 && fmt.size != 18 {
        return Err(WavError::InvalidFormat);
    }
    if fmt.size == 18 && field16(16)? != 0 {
        return Err(WavError::InvalidFormat);
    }
    let channels = field16(2)?;
    let rate = field32(4)?;
    let byte_rate = field32(8)?;
    let align = field16(12)?;
    let bits = field16(14)?;
    let integer = format == 1 && [8, 16, 24, 32].contains(&bits);
    let floating = format == 3 && [32, 64].contains(&bits);
    if !integer && !floating {
        return Err(WavError::UnsupportedFormat);
    }
    if channels == 0 || channels > MAX_CHANNELS || rate == 0 || rate > MAX_SAMPLE_RATE {
        return Err(WavError::InvalidFormat);
    }
    if align as u32 != channels as u32 * (bits / 8) as u32
        || byte_rate as u64 != rate as u64 * align as u64
    {
        return Err(WavError::InvalidFormat);
    }
    if !data.size.is_multiple_of(align as usize) {
        return Err(WavError::InvalidDataSize);
    }
    let hash = Sha256::digest(bytes);
    Ok(WavInfo {
        audio_format: format,
        channels,
        sample_rate: rate,
        byte_rate,
        block_align: align,
        bits_per_sample: bits,
        frames: (data.size / align as usize) as u64,
        data_bytes: data.size,
        data_offset: data.offset,
        chunks,
        source_sha256: format!("{hash:x}"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn wav(bits: u16, channels: u16, frames: u16) -> Vec<u8> {
        let align = channels * (bits / 8);
        let data_len = frames as u32 * align as u32;
        let mut b = Vec::new();
        b.extend(b"RIFF");
        b.extend((36 + data_len).to_le_bytes());
        b.extend(b"WAVEfmt ");
        b.extend(16u32.to_le_bytes());
        b.extend(1u16.to_le_bytes());
        b.extend(channels.to_le_bytes());
        b.extend(44100u32.to_le_bytes());
        b.extend((44100u32 * align as u32).to_le_bytes());
        b.extend(align.to_le_bytes());
        b.extend(bits.to_le_bytes());
        b.extend(b"data");
        b.extend(data_len.to_le_bytes());
        b.extend(vec![0; data_len as usize]);
        b
    }
    fn fix_riff_size(b: &mut [u8]) {
        let len = (b.len() - 8) as u32;
        b[4..8].copy_from_slice(&len.to_le_bytes());
    }
    #[test]
    fn parses_pcm_and_preserves_source() {
        for bits in [8, 16, 24, 32] {
            let bytes = wav(bits, 2, 20);
            let untouched = bytes.clone();
            let info = inspect_wav(&bytes).unwrap();
            assert_eq!(info.bits_per_sample, bits);
            assert_eq!(info.frames, 20);
            assert_eq!(info.data_offset, 44);
            assert_eq!(info.source_sha256.len(), 64);
            assert_eq!(bytes, untouched);
        }
    }
    #[test]
    fn rejects_corrupt_and_inconsistent_files() {
        assert_eq!(inspect_wav(&[]), Err(WavError::TooShort));
        let mut b = wav(16, 1, 2);
        b[0] = b'X';
        assert_eq!(inspect_wav(&b), Err(WavError::NotWave));
        let mut b = wav(16, 1, 2);
        b.pop();
        assert_eq!(inspect_wav(&b), Err(WavError::SizeMismatch));
        let mut b = wav(16, 1, 2);
        b[32] = 0;
        assert_eq!(inspect_wav(&b), Err(WavError::InvalidFormat));
        let mut b = wav(16, 1, 2);
        b[20] = 6;
        assert_eq!(inspect_wav(&b), Err(WavError::UnsupportedFormat));
    }
    #[test]
    fn handles_unknown_odd_sized_chunks() {
        let mut b = wav(16, 1, 2);
        b.splice(12..12, [b'J', b'U', b'N', b'K', 1, 0, 0, 0, 42, 0]);
        fix_riff_size(&mut b);
        let info = inspect_wav(&b).unwrap();
        assert_eq!(info.data_offset, 54);
        let ids: Vec<&[u8; 4]> = info.chunks.iter().map(|c| &c.id).collect();
        assert_eq!(ids, [b"JUNK", b"fmt ", b"data"]);
    }
    #[test]
    fn rejects_duplicate_and_misordered_chunks() {
        let mut b = wav(16, 1, 2);
        let fmt = b[12..36].to_vec();
        b.extend(&fmt);
        fix_riff_size(&mut b);
        assert_eq!(inspect_wav(&b), Err(WavError::DuplicateChunk));
        let mut b = wav(16, 1, 2);
        b.extend(b"data\x02\x00\x00\x00\x00\x00");
        fix_riff_size(&mut b);
        assert_eq!(inspect_wav(&b), Err(WavError::DuplicateChunk));
        // data, then fmt
        let b0 = wav(16, 1, 2);
        let mut b = b0[0..12].to_vec();
        b.extend(&b0[36..]);
        b.extend(&b0[12..36]);
        assert_eq!(inspect_wav(&b), Err(WavError::ChunkOrder));
    }
    #[test]
    fn rejects_extensible_containers_and_garbage_ids() {
        let mut b = wav(16, 1, 2);
        b[20..22].copy_from_slice(&0xFFFEu16.to_le_bytes());
        assert_eq!(inspect_wav(&b), Err(WavError::UnsupportedExtensible));
        let mut b = wav(16, 1, 2);
        b[0..4].copy_from_slice(b"RF64");
        assert_eq!(inspect_wav(&b), Err(WavError::UnsupportedContainer));
        let mut b = wav(16, 1, 2);
        b[36] = 0;
        assert_eq!(inspect_wav(&b), Err(WavError::InvalidChunkId));
    }
    #[test]
    fn enforces_chunk_count_limit() {
        let build = |n: usize| {
            let mut b = wav(16, 1, 1);
            for _ in 0..n - 2 {
                b.splice(12..12, *b"JUNK\0\0\0\0").for_each(drop);
            }
            fix_riff_size(&mut b);
            b
        };
        assert_eq!(
            inspect_wav(&build(MAX_CHUNKS)).unwrap().chunks.len(),
            MAX_CHUNKS
        );
        assert_eq!(
            inspect_wav(&build(MAX_CHUNKS + 1)),
            Err(WavError::TooManyChunks)
        );
    }
    #[test]
    fn hash_is_exact_source_hash() {
        let info = inspect_wav(&wav(16, 1, 0)).unwrap();
        assert_eq!(info.source_sha256.len(), 64);
        assert_ne!(
            info.source_sha256,
            inspect_wav(&wav(16, 2, 0)).unwrap().source_sha256
        );
    }

    /// Cross-implementation corpus shared with apps/desktop/tests/wavParity.test.mjs.
    const CORPUS: &str = include_str!("../../../fixtures/wav/cases.tsv");

    fn unhex(s: &str) -> Vec<u8> {
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
            .collect()
    }
    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }
    /// Serialises a result in exactly the corpus format used by wavCorpus.mjs.
    fn describe(result: &Result<WavInfo, WavError>) -> String {
        match result {
            Err(e) => format!("ERR\t{e:?}"),
            Ok(i) => {
                let chunks: Vec<String> = i
                    .chunks
                    .iter()
                    .map(|c| format!("{}@{}+{}", hex(&c.id), c.offset, c.size))
                    .collect();
                format!(
                    "OK\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
                    i.audio_format,
                    i.channels,
                    i.sample_rate,
                    i.bits_per_sample,
                    i.frames,
                    i.data_offset,
                    i.data_bytes,
                    chunks.join(","),
                    i.source_sha256
                )
            }
        }
    }
    #[test]
    fn matches_shared_corpus() {
        let mut checked = 0;
        for line in CORPUS
            .lines()
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
        {
            let mut cols = line.splitn(3, '\t');
            let (name, bytes, expected) = (
                cols.next().unwrap(),
                cols.next().unwrap(),
                cols.next().unwrap(),
            );
            assert_eq!(
                describe(&inspect_wav(&unhex(bytes))),
                expected,
                "corpus case {name}"
            );
            checked += 1;
        }
        assert!(checked > 100, "corpus unexpectedly small: {checked}");
    }

    /// Deterministic mutation fuzzing: no panics, and accepted files satisfy invariants.
    #[test]
    fn fuzz_mutations_never_panic_and_keep_invariants() {
        let mut state = 0x9E37_79B9u32;
        let mut rand = move || {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            state
        };
        let seeds = [wav(16, 1, 3), wav(24, 2, 2), wav(8, 1, 5)];
        let edges = [
            0u32,
            1,
            2,
            15,
            16,
            17,
            18,
            0x7FFF_FFFF,
            0xFFFF_FFFE,
            0xFFFF_FFFF,
        ];
        for _ in 0..20_000 {
            let mut b = seeds[(rand() % 3) as usize].clone();
            for _ in 0..1 + rand() % 4 {
                let at = (rand() as usize) % b.len().max(1);
                match rand() % 6 {
                    0 if at < b.len() => b[at] ^= 1 << (rand() % 8),
                    1 if at < b.len() => b[at] = [0x00, 0xFF, 0x20, 0x7F][(rand() % 4) as usize],
                    2 if at + 4 <= b.len() => b[at..at + 4]
                        .copy_from_slice(&edges[(rand() as usize) % edges.len()].to_le_bytes()),
                    3 => b.truncate(at),
                    4 => b.push((rand() & 0xFF) as u8),
                    5 if b.len() >= 12 => b
                        .splice(12..12, [b'J', b'U', b'N', b'K', 1, 0, 0, 0, 0, 0])
                        .for_each(drop),
                    _ => {}
                }
            }
            if b.len() >= 8 && rand() % 2 == 0 {
                fix_riff_size(&mut b);
            }
            if let Ok(i) = inspect_wav(&b) {
                assert!(i.data_offset + i.data_bytes <= b.len());
                assert_eq!(i.frames * i.block_align as u64, i.data_bytes as u64);
                assert!(i.channels >= 1 && i.channels <= MAX_CHANNELS);
                assert!(i.sample_rate >= 1 && i.sample_rate <= MAX_SAMPLE_RATE);
                assert!(i.chunks.iter().all(|c| c.offset + c.size <= b.len()));
            }
        }
    }
}
