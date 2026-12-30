// The microphone of an iPad: clean, but 35 dB too low. The agent gets it as loud as a draft, and the shapes on the page move all the same.
import { spawnSync } from 'node:child_process'
import { browser, check, finish, recorder, sleep, speech } from './tools.mjs'

const lufs = file => Number(/I:\s+(-?[\d.]+) LUFS/.exec(spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.split('Summary:')[1])[1])
const tallest = page => page.js(`Math.max(...[...document.querySelectorAll('#wave i')].map(i => i.offsetHeight)) / document.getElementById('wave').offsetHeight`)
const voice = speech('voice', 'Never put all your eggs in one basket.', { lead: 1.3, tail: 4, gain: -35, hiss: 0.0001 }), device = await browser(voice)

const ask = recorder('ask', 'Never put all your eggs in one basket.', '--out', 'take.wav'), page = await device.open(await ask.link)
await page.says('Not recorded yet'); await page.click('Record'); await page.word('Speak'); await sleep(1800); const live = await tallest(page); check(live > 0.6, `the live shape follows a quiet voice: ${live.toFixed(2)}`)
await sleep(600); await page.click('Stop and save'); await page.word('Saved'); await sleep(1500); const drawn = await tallest(page); check(drawn > 0.5, `and so does the one that stays: ${drawn.toFixed(2)}`); check(!/Too loud|close to the noise|can't hear/.test(await page.text()), 'with no warning');

await page.click('Send'); const { code, out: { lines: [line] } } = await ask.ended, [loud, raw] = [line.file, line.original].map(lufs)
check(code === 0 && Math.abs(loud + 18) < 1.5 && Math.abs(line.lufs - loud) < 0.3, `the agent gets ${loud} LUFS`); check(raw < -40 && Math.abs(loud - raw - line.gain_db) < 1.5, `and the original, untouched, at ${raw} LUFS`)
finish(page)
