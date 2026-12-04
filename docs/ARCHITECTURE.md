# Architecture

## Present state

KAYA includes a standalone Rust library (sample-buffer primitives and binary WAV inspection) and a React/Vite browser prototype. They are not connected yet, so WAV parsing currently exists in both.

The browser prototype has two data paths:

- **Decoded audio** (Web Audio) drives playback, the waveform, the spectrogram and signal statistics.
- **Original file bytes** drive WAV metadata, the SHA-256 hash, the PCM sample inspector, LSB embedding/extraction and the before/after comparison, so these never depend on browser decoding.

Heavy work (spectrogram STFT and full-track comparison) runs in cancellable Web Workers. Fixed memory limits guard source, decoded PCM and steganography buffers; there is no streaming import yet.

## Target architecture

- Rust core: deterministic DSP operations, sample-format-aware import/export, and experiment provenance.
- Thin desktop integration: Tauri commands or a carefully specified bridge.
- React UI: waveform, spectrogram, metadata, annotations and processing history.
- Local persistence: source-file reference, operations, derived signals, hashes, settings.

## Evidence integrity

Browser-decoded audio data is not the same as original encoded file bytes; it may be converted or resampled. Future forensic workflows must preserve exact original bytes, source metadata, and reproducible conversion parameters. The UI prototype makes no forensic authenticity claims.
