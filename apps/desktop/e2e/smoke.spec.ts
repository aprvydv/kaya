import { test, expect, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'

/** 16-bit mono PCM sine wave. */
function sineWav(seconds = 1, rate = 8000, hz = 440): Buffer {
  const frames = seconds * rate, b = Buffer.alloc(44 + frames * 2)
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34)
  b.write('data', 36); b.writeUInt32LE(frames * 2, 40)
  for (let i = 0; i < frames; i++) b.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * hz * i / rate)), 44 + i * 2)
  return b
}

/** Fails the test on uncaught page errors, console errors, or requests leaving the local origin. */
function watch(page: Page) {
  const problems: string[] = []
  page.on('pageerror', e => problems.push(`pageerror: ${e.message}`))
  page.on('console', m => { if (m.type() === 'error') problems.push(`console: ${m.text()}`) })
  page.on('request', r => {
    const url = new URL(r.url())
    if (!['127.0.0.1:4173', ''].includes(url.host) && !['blob:', 'data:'].includes(url.protocol))
      problems.push(`network egress: ${r.url()}`)
  })
  return problems
}

const importFile = (page: Page, name: string, buffer: Buffer) =>
  page.locator('input[type=file]').setInputFiles({ name, mimeType: 'audio/wav', buffer })

test('imports a WAV, shows exact metadata and hash, and round-trips an LSB payload', async ({ page }) => {
  const problems = watch(page)
  await page.goto('/')
  await expect(page).toHaveTitle(/KAYA/)

  const wav = sineWav()
  await importFile(page, 'sine.wav', wav)
  const inspector = page.getByRole('region', { name: 'WAV file inspection' })
  await expect(inspector).toBeVisible()
  await expect(inspector).toContainText('RIFF / WAVE')
  await expect(inspector).toContainText('PCM integer · 16-bit')
  await expect(inspector).toContainText('8,000 Hz')
  await expect(inspector).toContainText(createHash('sha256').update(wav).digest('hex'))

  await page.getByLabel('SECRET MESSAGE (NOT ENCRYPTED)').fill('kaya smoke ✓')
  await page.getByRole('button', { name: 'EMBED IN COPY' }).click()
  await page.getByRole('button', { name: 'VERIFY EXTRACTION' }).click()
  await expect(page.locator('.stegorecovered pre')).toHaveText('kaya smoke ✓')
  await expect(page.getByRole('region', { name: 'Before and after PCM comparison' })).toBeVisible()

  expect(problems).toEqual([])
})

test('rejects a malformed WAV with a clear error and no inspector', async ({ page }) => {
  const problems = watch(page)
  await page.goto('/')
  const good = sineWav(0.1)
  // Duplicate the format chunk: must be rejected, not silently accepted.
  const bad = Buffer.concat([good.subarray(0, 36), good.subarray(12, 36), good.subarray(36)])
  bad.writeUInt32LE(bad.length - 8, 4)
  await importFile(page, 'duplicate-fmt.wav', bad)
  await expect(page.getByRole('alert')).toContainText('more than one format or data chunk')
  await expect(page.getByRole('region', { name: 'WAV file inspection' })).toHaveCount(0)
  expect(problems).toEqual([])
})
