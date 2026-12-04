# Roadmap

## Milestone 0 — Repository and working prototype

- [x] Rust workspace with tested AudioBuffer primitive (CI runs tests)
- [x] React/Vite single-screen interface
- [x] Local audio loading, waveform preview and playback via Web Audio and HTML audio
- [ ] Tauri app and Rust bridge

## Milestone 1 — Signal inspection

- [x] Classic RIFF/WAVE metadata and original-file SHA-256 in separate Rust and browser inspectors (Rust/UI bridge pending)
- [x] Browser-decoded channel-specific min/max waveform with zoom/pan and playback-linked seeking
- [x] Browser-decoded Hann-windowed FFT spectrogram, shared time view and waveform playback cursor (spectrogram cursor and native Rust integration pending)
- [x] Region statistics and dominant-frequency estimation
- [x] Sample value inspector (bit-accurate 8/16/24/32-bit integer PCM, raw bytes and offsets)
- [x] Off-main-thread spectrogram and comparison (cancellable Web Workers)
- [x] Memory limits for source, decoded PCM and steganography buffers
- [ ] Hardened RIFF/WAVE parser for ambiguous or malicious chunks (#13)
- [ ] Unified Rust and browser engines with cross-implementation tests (#14)

## Milestone 2 — Reproducible audio operations

- [ ] Non-destructive gain/trim/filter pipeline
- [ ] Operation parameter and version history
- [ ] Source/output export and regression tests

## Milestone 3 — Steganography research

- [x] LSB embedding and extraction on 16-bit PCM WAV (length header, CRC32, source preserved, WAV export)
- [ ] LSB support for other lossless PCM bit depths
- [x] Capacity, MSE, SNR and PSNR metrics with LSB bit-plane comparison
- [ ] BER metric
- [ ] Controlled noise/resampling/compression tests
- [ ] Structured experiment reports
- [ ] Secret-data handling review and network-egress verification (#15)

## Milestone 4 — Extensibility

- [ ] Documented plugin protocol
- [ ] Batch benchmarks and experiment comparison
- [ ] Steganalysis research workflows
