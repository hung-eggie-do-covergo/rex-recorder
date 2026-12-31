// While they present: a microphone that hears almost nothing says so, somebody who thinks is left alone, and another one can be chosen in the middle of a line.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { around, browser, check, finish, folder, recorder, sleep, speech, until } from './tools.mjs'

const line = 'Every good story starts with a dinosaur.', other = 'Then it finds a warm cup of coffee.', make = (name, ...filter) => { const file = join(folder, `${name}.wav`); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', voice, '-af', ...filter, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s24le', file]); return file }
const voice = speech('voice', `${line} [[slnc 9000]] ${other}`, { lead: 1, tail: 60 })
// As a real headset gave it: the words sink into the room, and only short knocks are as loud as speech.
const faint = make('faint', "volume='if(lt(mod(t,1.3),0.1),0.12,0.0008)':eval=frame"), phone = make('phone', 'lowpass=5000,lowpass=5000,lowpass=5000,aresample=16000,aresample=48000:filter_size=256'), base64 = file => readFileSync(file).toString('base64')
const device = await browser(voice), host = await around('width:820px;height:44px;display:block')
const start = async sounds => {
  const run = recorder('live'); run.id = JSON.parse(await until(() => /^{.*\n/.exec(run.out)?.[0], 'the id')).id
  const page = await device.open(`${host.url}?r=${run.id}&tab&live`, [900, 500]); page.framed = true; await until(async () => (await page.js(`said.some(({ type }) => type === 'ready')`, true).catch(() => false)), 'ready')
  // Each microphone has a sound of its own.
  await page.js(`window.opened = []; navigator.mediaDevices.getUserMedia = async ({ audio }) => {
    const id = audio.deviceId?.exact ?? 'usual', context = new AudioContext({ sampleRate: 48000 }), source = context.createBufferSource(), end = context.createMediaStreamDestination()
    source.buffer = await context.decodeAudioData(Uint8Array.from(atob(sounds[id]), c => c.charCodeAt()).buffer); source.connect(end); source.start()
    const track = end.stream.getAudioTracks()[0]; Object.defineProperty(track, 'label', { value: names[id] }); opened.push(track); return end.stream }; window.names = { usual: 'Desk Microphone', b2: 'Headset' }; window.sounds = ${JSON.stringify(Object.fromEntries(Object.entries(sounds).map(([id, file]) => [id, base64(file)])))}; 0`)
  const tell = (type, more) => page.js(`document.querySelector('iframe').contentWindow.postMessage(${JSON.stringify({ app: 'rex-browser', type, ...more })}, location.origin)`, true), status = () => page.js(`document.getElementById('status').innerText`)
  return { run, page, tell, status, says: (text, limit) => until(async () => (await status()).includes(text), text, limit).catch(async error => { throw new Error(`${error.message}. It says: ${await status()} ${page.errors}`) }),
    change: () => page.js(`document.querySelector('#another:not([hidden]) #mic') ? 'there' : 'hidden'`), choose: id => page.js(`{ const list = document.getElementById('mic'); list.value = '${id}'; list.dispatchEvent(new Event('change')) }`) }
}

// Nobody hears them. They choose another microphone, and say the line again.
let { run, page, tell, status, says, change, choose } = await start({ usual: faint, b2: voice }); await tell('line', { line }); await page.click('Keep my voice'); await says('Recording'); await sleep(3000); check(!/Almost/.test(await status()) && await change() === 'hidden', 'it gives them a moment to begin')
await says('Almost nothing from Desk Microphone.'); check((await status()).includes('Recording') && await change() === 'there', 'then it says which microphone hears almost nothing, and offers another'); if (process.env.SHOTS) await page.shot('deaf')
await choose('b2'); await until(() => page.js('opened.length === 2'), 'the other microphone'); await says('Recording'); await sleep(2500); check(!/Almost/.test(await status()) && await change() === 'hidden', 'with one that hears them it is quiet'); check(await page.js(`opened[0].readyState`) === 'ended', 'the first one is closed')
// It heard the line, so a long silence after it only means that they think.
await sleep(6500); check(!/Almost/.test(await status()), 'somebody who thinks is left alone'); await tell('end')
let { code, out } = await run.ended; check(code === 0 && out.lines.length === 1 && (out.lines[0].as_written || out.lines[0].not_checked) && out.lines[0].other_takes?.length === 1, `the take from the good one counts, and the other is kept ${out.lines[0].heard ?? ''}`)

// One that sounds like a phone. The browser says 48 kHz, and the Mac finds out after the first line. They change it in the middle of the next.
;({ run, page, tell, status, says, change, choose } = await start({ usual: voice, b2: phone })); await page.js(`localStorage.removeItem('mic')`); await choose('b2'); await tell('line', { line }); await page.click('Keep my voice'); await says('Recording'); await sleep(4000); await tell('line', { line: other })
await says('Only 16 kHz from Headset.'); check(await change() === 'there', 'it says when a microphone gives only 16 kHz'); await tell('end'); await run.ended
;({ run, page, tell, status, says, change, choose } = await start({ usual: voice, b2: voice })); await tell('line', { line }); await page.click('Keep my voice'); await says('Recording'); await sleep(3000); await choose(''); await until(() => page.js('opened.length === 2'), 'the other microphone'); await says('Recording'); await sleep(4000); await tell('end');
({ code, out } = await run.ended); check(code === 0 && out.lines[0].seconds > 6.5 && !out.lines[0].other_takes, `a take with a voice in it goes on with the other microphone: ${out.lines[0].seconds} s`)
finish(page)
