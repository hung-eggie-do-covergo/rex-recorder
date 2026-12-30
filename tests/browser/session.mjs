// Safari refuses the microphone while a page says that it only plays, as rex-dailies's does after a take. Here that is made up: Chrome has no such rule.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { around, browser, check, env, finish, recorder, sleep, speech, until } from './tools.mjs'

const ask = recorder('ask', 'Say this.'), id = new URL(await ask.link).searchParams.get('r'), host = await around('width:1100px;height:800px')
const device = await browser(speech('voice', 'Say this.', { lead: 1.3, tail: 4 })), page = await device.open(`${host.url}?r=${id}&tab`); page.framed = true
const log = () => readFileSync(join(env.REX_RECORDER_HOME, 'server.log'), 'utf8').split('\n').filter(line => line.includes("didn't start"))
await page.says('Not recorded yet')
await page.js(`for (const at of [window, parent]) Object.defineProperty(at.navigator, 'audioSession', { value: { type: 'auto' } })
  window.asks = 0; window.tracks = []; window.refusals = 0; window.slow = 0; window.real = navigator.mediaDevices.getUserMedia
  navigator.mediaDevices.getUserMedia = async want => {
    asks++; const types = [navigator.audioSession.type, parent.navigator.audioSession.type]; await new Promise(resolve => setTimeout(resolve, slow))
    if (types.includes('playback') || refusals-- > 0) throw new DOMException('AudioSession category is not compatible with audio capture.', 'InvalidStateError')
    const stream = await real(want); tracks.push(...stream.getTracks()); return stream }; 0`)
const types = () => page.js(`[navigator.audioSession.type, parent.navigator.audioSession.type].join()`), play = () => page.js(`parent.navigator.audioSession.type = 'playback'; asks = 0`)

await play(); await page.click('Record'); await page.word('Speak'); check(await types() === 'play-and-record,play-and-record' && await page.js('asks') === 1, 'after a take was played the microphone opens at once'); await sleep(1500); await page.click('Stop and save'); await page.word('Saved'); check(await types() === 'auto,auto' && !log().length, 'and afterwards the pages may play again')

await play(); await page.js('refusals = 1'); await page.click('Again'); await page.word('Speak'); check(await page.js('asks') === 2, 'refused once, it tries again by itself'); await sleep(1500); await page.click('Stop and save'); await page.word('Saved'); await page.says('Takes (2)')
await until(() => log().length === 1, 'the log'); check(/getUserMedia, try 1: InvalidStateError "AudioSession .*", session auto\/playback then play-and-record\/play-and-record, in a frame$/.test(log()[0]), `the log says why: ${log()[0]}`)

await play(); await page.js('refusals = 1'); await page.click('Again'); await until(() => page.js('asks === 1'), 'it to ask'); await page.click('Stop and save'); await page.says('Too short'); check(await page.js('tracks.length === 3 && tracks.every(track => track.readyState === "ended")'), 'Stop works as soon as it records, and leaves no microphone open')

await play(); await page.js('refusals = 2'); await page.click('Again'); await page.says('InvalidStateError'); await until(() => log().length === 4, 'the log'); check(await page.js('asks') === 2 && await types() === 'auto,auto', 'refused twice, it says so'); await page.click('Try again'); await page.word('Speak'); await sleep(1500); await page.click('Stop and save'); await page.says('Takes (3)'); check(true, 'and Try again works')
finish(page)
