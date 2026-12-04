# KAYA

**Explore what sound conceals.**

KAYA is an early-stage open-source audio engineering, signal analysis, and digital forensics workstation. My goal is to unite reliable audio inspection, non-destructive editing, reproducible signal experiments, and steganography research.

> **Status: pre-alpha.** The browser prototype can inspect WAV files down to individual sample bytes, visualise and measure the signal, and run LSB steganography experiments with before/after distortion metrics. The Rust core is tested but not yet connected to the UI, and there is no desktop (Tauri) build yet. This software is not a validated forensic instrument.

## What works today

**Import and integrity**
- Local WAV import with RIFF/WAVE metadata inspection and a SHA-256 hash of the original file bytes
- Size limits for browser import (96 MiB source, 128 MiB decoded PCM) so large files fail safely instead of exhausting memory
- Stale or out-of-order async imports are rejected, so the session always reflects the latest file

**Signal Explorer**
- Channel-specific min/max waveform with zoom, pan, drag-to-select regions and click-to-seek playback
- Hann-windowed FFT spectrogram sharing the waveform's time view, computed in a cancellable Web Worker so the UI stays responsive
- Region statistics and dominant-frequency estimation

**Sample Inspector**
- Bit-accurate reader for 8/16/24/32-bit integer PCM showing each sample's raw bytes, byte offset, and signed value

**LSB Steganography Lab** (16-bit PCM WAV)
- Embed and extract UTF-8 messages in the least significant bits, framed with a length header and CRC32 integrity check
- The original file is never modified: embedding works on a copy, and all non-LSB bits and header chunks are preserved
- Capacity readout, extraction verification, scanning a file for an existing KAYA payload, and WAV export

**Before/after comparison**
- Exact PCM comparison of the original and the embedded copy: changed samples, MSE, SNR, PSNR, and LSB bit-plane statistics, with a table of changed samples
- Full-track comparison runs once per embed in a dedicated Web Worker

LSB embedding here is a research tool. It is not encryption and does not hide the presence of data from steganalysis.

## Run the prototype

Requirements: Node.js 22+, npm.

```bash
cd apps/desktop
npm install
npm run dev
```

Select a local WAV file. Everything runs in your browser; your file is not uploaded to a server.

## Tests and checks

```bash
cd apps/desktop
npm ci                 # exact versions from package-lock.json
npm run typecheck
npm run lint
npm test               # DSP, parsing, steganography, limits and WAV parity tests
npm run e2e            # Playwright smoke tests against a production build

# Rust core, from the repository root (toolchain pinned in rust-toolchain.toml)
cargo fmt --all --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked

# Licence allow-list for every npm and Cargo dependency
node scripts/check-licenses.mjs
```

CI runs the Rust and UI checks on Linux, Windows and macOS, the browser smoke tests on Linux, and dependency audits (npm, RustSec, licences) on every pull request and weekly. Passing these checks does not make KAYA a validated or production-ready forensic tool.

## Product principles

- Preserve source files and distinguish decoded audio from original bytes.
- Keep analyses reproducible and report parameters.
- Separate DSP engine from its visual interface.
- Benchmark algorithms instead of claiming imperceptibility or forensic certainty.

## Repository

- `apps/desktop`: React + TypeScript frontend prototype (Tauri integration planned).
- `crates/kaya-core`: Rust audio-buffer primitives and binary WAV inspection.
- `docs`: [architecture](docs/ARCHITECTURE.md), [WAV parsing policy](docs/WAV_PARSING.md), [roadmap](docs/ROADMAP.md) and [next steps](docs/NEXT_STEPS.md).

## What's next

Development is paused. [docs/NEXT_STEPS.md](docs/NEXT_STEPS.md) records the current state and the order to resume in:

1. Fix UI edge cases and make the remaining lint rules blocking (#17).
2. Review secret-data handling and verify no network egress (#15).
3. Unify the Rust and browser engines behind a Tauri desktop app (#14).
4. Add a non-destructive processing pipeline with operation history and export (#3).
5. Extend the steganography lab with robustness tests (noise, resampling, compression) and structured experiment reports.

See [docs/ROADMAP.md](docs/ROADMAP.md) for the full milestone list.

## License

MIT for code authored in this repository. Third-party dependencies retain their own licenses.
