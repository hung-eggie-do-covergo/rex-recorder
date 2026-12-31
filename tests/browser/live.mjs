// The strip beside a presentation, in a frame as rex-browser shows it: a take for each line, and no first or last word lost.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { around, browser, check, env, finish, folder, recorder, rexLog, samples, serverPid, sleep, speech, until } from './tools.mjs'

const start = async (...words) => { const run = recorder('live', ...words); run.id = JSON.parse(await until(() => /^{.*\n/.exec(run.out)?.[0], 'the id')).id; return run }
const lines = ['Every good story starts with a dinosaur.', 'Then it finds a warm cup of coffee.', 'Nobody knows where the eggs came from.', 'And they all went home again.']
const voice = speech('voice', lines.join(' [[slnc 1000]] '), { lead: 1, tail: 60 }), device = await browser(voice), host = await around('width:700px;height:44px;display:block')
/** Where each line is in the sound, by the long pauses between them. */
const { data } = samples(voice), loud = []; for (let at = 0; at < data.length; at += 480) if (data.subarray(at, at + 480).some(value => Math.abs(value) > 0.02)) loud.push(at / 48000)
const spoken = loud.filter((at, i) => !i || at - loud[i - 1] > 0.7).map(from => [from, loud.findLast((at, i) => at >= from && !loud.slice(loud.indexOf(from) + 1, i + 1).some((next, j) => next - loud[loud.indexOf(from) + j] > 0.7))])

const open = async run => { const page = await device.open(`${host.url}?r=${run.id}&tab&live`, [700, 500]); page.framed = true; await ready(page); return page }
const said = (page, type) => page.js(`said.filter(({ type }) => type === '${type}')`, true), ready = page => until(async () => (await said(page, 'ready').catch(() => [])).length, 'ready')
const tell = (page, type, more) => page.js(`document.querySelector('iframe').contentWindow.postMessage(${JSON.stringify({ app: 'rex-browser', type, ...more })}, location.origin)`, true)
const status = page => page.js(`document.getElementById('status').innerText`), says = (page, text, limit) => until(async () => (await status(page))?.includes(text), `“${text}”`, limit).catch(async error => { throw new Error(`${error.message}. It says: ${await status(page)} ${page.errors}`) })
const lights = async page => (await said(page, 'recording')).map(({ on }) => on ? 'on' : 'off').join(' '), last = async page => (await lights(page)).split(' ').at(-1)
const takes = run => readdirSync(join(env.REX_RECORDER_HOME, 'requests', run.id)).filter(name => /take\d+\.wav$/.test(name)).length

// Four lines, changed as people do it: before the last word is out, after the first one of the next, and in between.
check(spoken.length === 4, `the made voice has four lines: ${JSON.stringify(spoken)}`)
let run = await start('--out', 'takes'), page = await open(run)
check(!readFileSync(rexLog, 'utf8').includes('client.url.open'), 'nothing opens by itself'); check(!run.out.includes('status') && run.out.split('\n').length === 2, 'the first line of stdout is the id')
await tell(page, 'line', { line: lines[0] }); await sleep(600); check(await lights(page) === '' && !await page.js('window.asked'), 'a line alone asks for no microphone'); await says(page, 'Not recording')
await page.click('Keep my voice'); await says(page, 'Recording'); const began = Date.now(), at = seconds => sleep(began + seconds * 1000 - Date.now())
await at(spoken[0][1] - 0.35); await tell(page, 'line', { line: lines[1] })
await at(spoken[2][0] + 0.35); await tell(page, 'line', { line: `  ${lines[2]}\n` })
await at((spoken[2][1] + spoken[3][0]) / 2); await tell(page, 'line', { line: lines[3] })
await at(spoken[3][1] + 0.5); await tell(page, 'line', { line: 'Nothing was said here.' }); await sleep(1500)
// Back to a line, in silence, and on.
await tell(page, 'line', { line: lines[1] }); await sleep(1500); check(await lights(page) === 'on', 'the light stays on from line to line'); await tell(page, 'end')
let { code, out } = await run.ended; await until(async () => (await said(page, 'done')).length, 'done'); check(code === 0 && await last(page) === 'off', 'the end sends all of it, and turns the light off')
check(JSON.stringify(out.lines.map(({ line }) => line)) === JSON.stringify([...lines, 'Nothing was said here.']), 'the lines are in the order they were said')
out.lines.slice(0, 4).forEach((row, i) => {
  const long = spoken[i][1] - spoken[i][0], got = row.speech.to - row.speech.from
  check(row.as_written || row.not_checked, `line ${i + 1} is whole, without the words around it ${row.heard ?? ''}`); check(Math.abs(got - long) < 0.25, `and has its own ${long.toFixed(2)} s: ${got.toFixed(2)}`)
  check(row.file.endsWith(`takes/0${i + 1}.wav`) && row.seconds > long + 0.8, 'its file has room around that')
})
const [first, second] = out.lines.map(row => row.original && readFileSync(row.original)); check(second.includes(first.subarray(-72_000)), 'one take goes on in the next without a sample missing')
check(out.lines[4].file === null && out.lines[4].other_takes.length === 1, 'a line where nothing was said has no file'); check(out.lines[1].other_takes?.length === 1 && out.lines[1].file, 'silence replaces no take')
check((await recorder('live', '--out', 'takes').ended).code === 2, 'a folder with takes is refused before anybody presents')

// A pause, and a strip that nobody can see, keep no sound. Neither ends the take.
run = await start(); page = await open(run); await page.click('Keep my voice'); await says(page, 'No line yet'); await tell(page, 'line', { line: lines[0] }); await sleep(1500)
await tell(page, 'pause', { on: true }); await says(page, 'Paused'); check(await last(page) === 'off', 'a pause turns the light off'); await sleep(2000); await tell(page, 'pause', { on: false }); await says(page, 'Recording')
const hide = async (style, what) => { await page.js(`document.querySelector('iframe').style.cssText += ';${style}'`, true); await until(async () => await last(page) === 'off', what); await sleep(1000); await page.js(`document.querySelector('iframe').style.cssText = 'width:700px;height:44px;display:block'`, true); await says(page, 'Recording'); check(true, `no sound is kept ${what}`) }
await hide('display:none', 'while it is hidden'); await hide('position:absolute;top:900px', 'while it is out of sight'); await hide('opacity:0', 'while it is invisible')
await page.click('Keep my voice'); await says(page, 'Not recording'); check(await page.js('microphone.readyState') === 'ended', 'off lets go of the microphone')
await tell(page, 'end'); ({ code, out } = await run.ended)
check(code === 0 && out.lines.length === 1 && out.lines[0].seconds > 1.5 && out.lines[0].seconds < 5, `one take, without the pauses: ${out.lines[0]?.seconds} s`)

// The page reloads in the middle of a line, then the connection goes, and they stop early.
run = await start(); page = await open(run); await tell(page, 'line', { line: lines[0] }); await page.click('Keep my voice'); await says(page, 'Recording'); await sleep(spoken[0][1] * 1000 + 300)
await page.js('location.reload()', true); await sleep(500); await ready(page); await says(page, 'Not recording'); await sleep(500); check(await lights(page) === '', 'after a reload it stays off until they tap'); await until(() => takes(run) === 1, 'the take from before the reload'); check(true, 'and what was said before it is there')
await tell(page, 'line', { line: lines[1] }); await page.click('Keep my voice'); await says(page, 'Recording'); host.away = true; host.server.closeAllConnections(); await says(page, 'The Mac doesn'); await sleep(spoken[0][1] * 1000)
await tell(page, 'line', { line: lines[2] }); await sleep(1500); check(await last(page) === 'on', 'without the Mac it goes on'); await tell(page, 'end'); await says(page, 'Sending'); await sleep(1500)
check(!(await said(page, 'done')).length && takes(run) === 1, 'it is not done while takes are only on the device')
// The recorder's server dies as well. The command that waits starts it again.
process.kill(serverPid(), 'SIGKILL'); await until(() => { try { return serverPid() } catch { } }, 'a new server'); host.renew(); host.away = false
;({ code, out } = await run.ended); check(code === 0 && out.lines.length === 3 && out.lines[0].problems.some(problem => problem.includes('cut off')) && out.lines[0].speech && out.lines[1].speech && out.lines[1].file, 'then the agent gets all of it, with the line that was cut off'); await until(async () => (await said(page, 'done')).length, 'done')

// A reload right before the end, a microphone that goes away or falls silent, and one that is refused.
run = await start(); page = await open(run); await tell(page, 'line', { line: lines[0] }); await page.js(`window.refuse = 'NotAllowedError'`); await page.click('Keep my voice'); await says(page, 'may not use'); check(await lights(page) === '', 'without a microphone there is no light')
await page.js('window.refuse = undefined'); await page.click('Keep my voice'); await says(page, 'Recording'); await sleep(2500); await page.js(`microphone.dispatchEvent(new Event('ended'))`); await says(page, 'The microphone stopped'); check(await last(page) === 'off', 'a microphone that is taken away turns the light off')
await page.click('Keep my voice'); await says(page, 'Recording'); await sleep(1000); await page.js('microphone.hold()'); await says(page, 'The microphone stopped', 12_000); check(await last(page) === 'off', 'and so does one that quietly stops')
await page.click('Keep my voice'); await says(page, 'Recording'); await sleep(spoken[0][1] * 1000); await page.js('location.reload()', true); await sleep(500); await ready(page); await tell(page, 'end'); ({ code, out } = await run.ended)
check(code === 0 && takes(run) === 3 && out.lines[0].other_takes.length === 2, 'after a reload the end still waits for the take that was cut off')

// The end comes while the browser still asks for the microphone, and nothing was said.
run = await start(); page = await open(run); await page.js(`window.real = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = async want => { await new Promise(resolve => { window.allow = resolve }); return window.late = await real(want) }; 0`)
await page.click('Keep my voice'); await says(page, 'Starting'); await tell(page, 'end'); ({ code, out } = await run.ended); check(code === 3 && out.status === 'declined' && !out.lines.length, 'nothing recorded: exit code 3')
await page.js('allow()'); await until(() => page.js(`window.late?.getTracks().every(track => track.readyState === 'ended')`), 'the microphone to close'); check(await lights(page) === '', 'a microphone that is allowed after the end is closed at once')
finish(page)
