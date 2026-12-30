// Compares what went into the browser's microphone with the original the agent gets: rate, length, level, and any sample that went missing.
// Needs the container. How many seconds, and which way the page takes the samples: node sound.mjs 150 [through]
// Chromium's pretend microphone gives 44.1 kHz, and only 48 kHz goes straight to the file. So for that way the test says it is 48,
// and compares at 44.1. The other way is Web Audio. There this Chromium puts in 10 ms of silence now and then, also without the page:
// then the original has to go on where it stopped, and the program has to report each one.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { browser, check, finish, recorder, samples, sleep, speech, work } from './tools.mjs'

const seconds = Number(process.argv[2] ?? 15), words = readFileSync(new URL('../../README.md', import.meta.url), 'utf8').replace(/[^\w ,.']+/g, ' ')
const straight = process.argv[3] !== 'through', rate = straight ? 44100 : 48000
let given = speech('voice', words.slice(0, seconds * 17 + 400), { lead: 1, tail: 1 })
const device = await browser(given, { box: true }), ask = recorder('ask', 'Read this.', '--out', 'take.wav', '--lang', 'xx-XX'), page = await device.open(await ask.link)
await page.says('Read this.')
if (straight) await page.js(`(() => { const real = MediaStreamTrack.prototype.getSettings; MediaStreamTrack.prototype.getSettings = function () { return { ...real.call(this), sampleRate: 48000 } } })()`)
if (straight) { const low = given.replace('.wav', '-44.wav'); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', given, '-ar', '44100', low]); given = low }
await page.click('Record'); await page.word('Speak'); await sleep(seconds * 1000); await page.click('Stop and save'); await page.word('Saved'); await page.says('Saved.', 30_000); await page.click('Send')
const { out } = await ask.ended, [line] = out.lines, got = samples(line.original), from = samples(given)
const { problems = [] } = line; console.log(JSON.stringify(line))
check(got.rate === rate && got.channels === 1 && got.bits === 24, `${rate} Hz, mono, 24 bits`)
check(line.seconds > seconds && line.seconds < seconds + 4, `${line.seconds} s long`)

/** Where a part of the take is in the original: the shift with the least difference, and how loud that difference is. */
function find(at, size, low, high) {
  let best = [-2, 0]
  for (let shift = low; shift <= high; shift++) {
    let cross = 0, a = 0, b = 0
    for (let i = 0; i < size; i += 3) { const x = got.data[at + i], y = from.data[at + i + shift] ?? 0; cross += x * y; a += x * x; b += y * y }
    const like = cross / Math.sqrt(a * b + 1e-20); if (like > best[0]) best = [like, shift, Math.sqrt(a / (b + 1e-20))]
  }
  return best
}
/** Resampling moves the sound by a part of a sample, which counts for a lot in a sharp "s". So this looks between the samples too. */
function alike(at, size, shift) {
  let most = 0
  for (let part = -0.5; part <= 0.5; part += 0.05) {
    const taps = Array.from({ length: 48 }, (_, k) => { const x = k - 24 - part; return (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * Math.cos(Math.PI * x / 50) ** 2 })
    let cross = 0, a = 0, b = 0
    for (let i = 0; i < size; i += 3) { const x = got.data[at + i]; let y = 0; for (let k = 0; k < 48; k++) y += taps[k] * (from.data[at + i + shift + k - 24] ?? 0); cross += x * y; a += x * x; b += y * y }
    most = Math.max(most, cross / Math.sqrt(a * b + 1e-20))
  }
  return most
}
const loud = (at, size) => { let sum = 0; for (let i = 0; i < size; i++) sum += got.data[at + i] ** 2; return Math.sqrt(sum / size) }
let at = 48000; while (loud(at, 4800) < 0.03) at += 480
const holes = []; for (let i = rate, zeros = 0; i < got.data.length; i++) { if (got.data[i] === 0) zeros++; else { if (zeros >= 128) holes.push([i - zeros, zeros]); zeros = 0 } }
let [, last] = find(at, 4800, -72_000, 72_000), before = 0
const likes = [], levels = [], moved = []
for (; at + 9600 < got.data.length - 9600; at += 24000) {
  if (loud(at, 4800) <= 0.02 || holes.some(([start, size]) => start < at + 4900 && start + size > at - 100)) continue
  const [, shift, level] = find(at, 4800, last - 1500, last + 1500), passed = holes.filter(([start]) => start < at)
  // How far the original is from where it should go on: 0 when nothing was dropped or doubled. A hole fades in and out, so it is a little longer than its zeros.
  const added = passed.slice(before).reduce((sum, [, size]) => sum + size, 0), off = last - shift - added
  moved.push(Math.max(0, -off - 3, off - 3 - 100 * (passed.length - before)))
  likes.push(alike(at, 4800, shift)); levels.push(20 * Math.log10(level)); last = shift; before = passed.length
}
const least = Math.min(...likes), reported = Number(/dropped out (\d+)/.exec(problems.join())?.[1] ?? 0)
console.log(`${likes.length} places compared, ${holes.length} holes, likeness at least ${least.toFixed(5)}, level ${Math.min(...levels).toFixed(2)} to ${Math.max(...levels).toFixed(2)} dB`)
check(moved.every(off => !off), `no sample was dropped or doubled ${moved.filter(Boolean)}`); check(least > 0.999, 'it is the same sound'); check(levels.every(level => Math.abs(level) < 0.3), 'at the same level')
check(straight ? !holes.length : reported === holes.length, `${reported} of ${holes.length} holes reported`)
check(problems.every(text => straight ? text.startsWith('Recorded at 44100') : text.startsWith('The sound dropped out')), `no other problems ${problems}`); check(existsSync(join(work, 'take.wav')), 'the file is where the agent wants it')
finish()
