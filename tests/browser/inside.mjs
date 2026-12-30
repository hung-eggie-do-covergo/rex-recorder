// The small form in a frame of another page, as rex-dailies shows it. The server around it passes the calls on, as rex-dailies's does.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { around, browser, check, env, finish, program, recorder, serverPid, sleep, speech, until, work } from './tools.mjs'

const host = await around('width:340px;height:300px')
let id
const device = await browser(speech('voice', 'Say it again.', { lead: 1.3, tail: 1 }))
const start = async (...words) => { const ask = recorder('ask', ...words, '--inside'); await ask.link; id = /Request (\w+)\./.exec(ask.err)[1]; return ask }
let ask = await start('Say it again.', '--out', 'one.wav')
// Another agent's request has the page of its own, and neither shows the other. This one is first, as a page that nobody sees disconnects.
const other = recorder('ask', 'For another agent.'), own = await device.open(await other.link); await own.says('For another agent.'); await until(() => other.err.includes('Shown on'), 'the other one to open'); const text = await own.text()
let page = await device.open(`${host.url}?r=${id}&inside`); page.framed = true
const said = async type => (await page.js('said', true)).filter(one => one.type === type), last = async type => (await said(type)).at(-1)
await page.says('Not recorded yet'); check(!text.includes('Say it again.') && !(await page.text()).includes('another agent'), 'a request for a draft stays in its draft'); other.child.kill(); check((await said('ready')).length === 1 && (await last('ready')).request === id && (await last('ready')).app === 'rex-recorder', 'it says that it is ready')
const tall = await until(async () => (await last('height'))?.height, 'the height'); check(tall > 250 && tall < 460, `the height it needs: ${tall} px`)
check(!(await page.text()).includes('Use this take'), 'without a take there is nothing to use')
await sleep(2500); check(!existsSync(env.REX_WAITING_HOME) || !readdirSync(env.REX_WAITING_HOME).some(name => name.includes(id)), 'it is not in the queue')

await page.js(`document.querySelector('iframe').contentWindow.focus()`, true); const top = () => page.js(`document.getElementById('yolk').getBoundingClientRect().top`), before = await top(); await page.key(' '); await page.word('Speak'); check(await top() === before, 'the button stays under the finger'); check((await last('recording')).on === true, 'it says when it records')
await sleep(2000); await page.key(' '); await page.word('Saved'); const take = await until(() => last('take'), 'the take')
check((await last('recording')).on === false && take.seconds > 2 && take.speech.from > 0.5 && take.speech.to > take.speech.from, `and what it got: ${JSON.stringify(take)}`)
const heard = await page.js(`fetch(new URL(${JSON.stringify(take.url)}, document.querySelector('iframe').contentWindow.location), { headers: { range: 'bytes=0-3' } }).then(async got => [got.status, await got.text()])`, true); check(heard[0] === 206 && heard[1] === 'RIFF', 'the draft can play it')

const answer = (type, more) => page.js(`document.querySelector('iframe').contentWindow.postMessage(${JSON.stringify({ app: 'rex-dailies', type, ...more })}, location.origin)`, true)
check(take.fresh === true, 'a new take plays at once in the draft'); await answer('playing', { id: take.id, on: true }); await page.says('Stop'); await page.click('Stop playing'); await until(() => last('stop'), 'it to stop'); await page.says('Play')
await page.click('Play'); const play = await until(() => last('play'), 'Play to be passed on'); check(play.id === take.id && play.url === take.url && play.speech.to === take.speech.to && !await last('playing'), 'Play plays it in the draft, not here')
await answer('playing', { id: take.id, on: true }); await page.says('Stop'); await answer('quiet'); await answer('playing', { on: false }); await page.says('Play'); check((await said('stop')).length === 1, 'and it knows when the draft is done')

// Another take while the way to the Mac is gone, then the page dies, and the recorder's server too.
host.away = true; await page.key(' '); await page.word('Speak'); await sleep(1500); host.server.closeAllConnections(); await page.key(' '); await page.word('Saved'); await page.says('The recorder is away')
check((await said('take')).length === 1, 'a take that only the device has is not given to the draft yet'); await page.click('Play'); await until(async () => (await last('playing'))?.on, 'it to play here'); await answer('quiet'); await until(async () => (await last('playing')).on === false, 'it to be quiet'); check((await said('play')).length === 1, 'but he can hear it here'); await device.crash()
process.kill(serverPid(), 'SIGKILL'); await until(() => { try { return serverPid() } catch { } }, 'a new server'); host.renew(); host.away = false
page = await device.open(`${host.url}?r=${id}&inside`); page.framed = true; await page.says('Takes (2)'); const second = await until(async () => { const one = await last('take'); return one?.id !== take.id && one }, 'the second take', 12_000); check(!!second, 'no take is lost when the connection, the page and the server are gone')

await page.js('location.reload()', true); await sleep(300); check((await until(() => last('take'), 'the take after a reload')).fresh === false, 'a reload plays nothing by itself')
// The most their page can give it, on an iPad that lies on its side.
const state = () => page.js(`JSON.stringify([innerHeight, document.body.classList.contains('low'), document.getElementById('wave').offsetHeight, document.getElementById('under').getBoundingClientRect().bottom <= innerHeight, document.documentElement.scrollHeight <= innerHeight])`).then(JSON.parse)
await answer('room', { height: 360 }); await sleep(300); const [small, low, wave, seen, whole] = await state(); check(low && small < 300 && !wave && seen && whole, `with little room it is ${small} px tall`);
const stay = () => page.js(`document.getElementById('record').getBoundingClientRect().top`); const starts = await stay(); await page.click('Record again'); await page.word('Speak'); await sleep(300); const moved = await stay() - starts; check(Math.abs(moved) < 1 && await page.js(`document.getElementById('record').getBoundingClientRect().bottom < innerHeight`), `Stop is where Record was: ${moved}`); await page.key('Escape'); await page.says('Thrown away')
await answer('room', { height: 900 }); await sleep(300); const [tall2, low2] = await state(); check(!low2 && tall2 > 400, 'and with more room it is whole again')
// Nothing slides away under a finger.
check(await page.js(`['text', 'note', 'word'].every(id => getComputedStyle(document.getElementById(id)).userSelect === 'none') && getComputedStyle(document.querySelector('textarea')).userSelect === 'text'`), 'a drag selects no words, but the field can be typed in')
const slides = await page.js(`(() => { scrollTo(80, 80); const all = [...document.querySelectorAll('*')].filter(it => it.id !== 'takes'); for (const it of all) { it.scrollLeft = 80; it.scrollTop = 80 } return all.filter(it => it.scrollLeft || it.scrollTop).map(it => it.id || it.tagName).join() + scrollX + scrollY })()`); check(slides === '00', `nothing scrolls: ${slides}`)

await page.click('Close'); await until(() => last('closed'), 'it to close'); await sleep(300); check(!ask.out, 'Close with a take keeps the request open')
await page.click('Use this take'); const { code, out } = await ask.ended; check((await until(() => last('used'), 'used')).id === second.id && code === 0 && out.lines[0].other_takes.length === 1 && out.lines[0].speech.to > 0.5, 'Use this take gives the agent its answer')
await page.says('Your take is in the draft.'); await answer('quiet'); await answer('playing', { on: false }); await sleep(200); check(!page.errors.length, `a late message from the draft does no harm ${page.errors}`)

ask = await start('Nothing yet.'); await page.js(`location.search = '?r=${id}&inside'`, true); await sleep(300); await page.says('Nothing yet.'); await page.js(`window.refuse = 'NotAllowedError'`); await page.click('Record'); await page.says('may not use'); check(!(await page.text()).includes('Use this take'), 'without a microphone and a take there is nothing to use'); ask.child.kill()
ask = await start('Never mind.'); await page.js(`location.search = '?r=${id}&inside'`, true); await sleep(300); await page.says('Never mind.'); await page.js(`document.querySelector('iframe').contentWindow.focus()`, true); await page.key('Escape'); const none = await ask.ended; check(none.code === 3 && !!await last('closed'), 'closing without a take ends the request')

// rex-dailies stops: what it started ends too, and it can wait for the same request again.
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }
const orphan = async (...words) => { const parent = spawn('/bin/sh', ['-c', '"$@" 2>&1 & echo "pid $!"; wait', 'sh', program, ...words], { env, cwd: work }); let text = ''; parent.stdout.on('data', data => { text += data }); const pid = Number(await until(() => /pid (\d+)/.exec(text)?.[1], 'it to start')); await until(() => /Request|Waiting/.test(text), 'it to wait'); await sleep(1500); const before = alive(pid); parent.kill('SIGKILL'); await until(() => !alive(pid), 'it to end'); return [before, /Request (\w+)/.exec(text)?.[1]] }
const [asked, left] = await orphan('ask', 'Left behind.', '--inside'), [waited] = await orphan('wait', left); check(asked && waited, 'it ends with the program that started it, also when it waits again')
const again = recorder('wait', left); page = await device.open(`${host.url}?r=${left}&inside`); page.framed = true; await page.says('Left behind.'); await page.click('Close'); check((await again.ended).code === 3, 'and the request is still there')
finish(page)
