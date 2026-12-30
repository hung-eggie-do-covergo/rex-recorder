// The whole way: an agent asks, a page records, the agent gets the files. Run with: node tests/browser/flow.mjs
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { browser as start, check, finish, recorder, rexLog, samples, sleep, speech, until, work } from './tools.mjs'

const browser = await start(speech('voice', 'We spun up three servers in my homelab, and then it broke.', { lead: 0.3, tail: 9 }))

// Three lines, with one said again, going back, and an earlier take put back.
const ask = recorder('ask', 'We spun up 3 servers in my homelab, and then it broke.', 'Ehh, no.', 'The third line.', '--out', 'takes')
const page = await browser.open(await ask.link)
await page.says('Line 1 of 3'); await page.says('Not recorded yet'); await page.says('To record (3)')
await until(() => readFileSync(rexLog, 'utf8').includes('-C client:pad do client.url.open url=http://localhost:'), 'it to open on the device that connected last')
await page.take(5); await page.says('Every word came out clear', 15_000)
check(true, 'the words are heard')
const high = () => page.js(`[...document.querySelectorAll('#wave i')].filter(bar => bar.offsetHeight > 10).length`)
check(await high() > 20, `the take shows its shape: ${await high()} high bars`)
await page.click('Next'); await page.says('Line 2 of 3'); check(await high() === 0, 'a line without a take has none'); await page.take(2)
await until(async () => (await page.note()).startsWith('I heard'), 'what was heard', 15_000)
await page.says('Some words were unclear'); check(await page.js(`document.querySelector('#text u')?.textContent`) === 'Ehh,', 'the unclear word is marked in the line')
await page.click("It's fine"); await page.says('Kept as it is.'); await page.says('To record (1)'); check(!(await page.js(`!!document.querySelector('#text u')`)), 'words that are fine are not marked any more')
await page.click('Back'); await page.says('Line 1 of 3'); await page.take(2)
// News that comes in while a button is held down must not swallow the tap.
await page.takes(2); await page.click('Use this one', async () => { await page.js(`fetch('words', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request: new URLSearchParams(location.search).get('r'), line: 2, text: 'The last line.' }) })`); await sleep(300) })
await until(() => page.js(`document.querySelector('#takes li:last-child .good')?.textContent === 'In use'`), 'take 1 to be used')
await page.click('Play take 1'); await page.played(5)
check(!(await page.text()).includes("can't play"), 'a take plays back from the Mac'); await page.click('Stop take 1'); await page.key('Escape')
await page.js(`(() => { const r = document.getElementById('wave').getBoundingClientRect(); document.getElementById('wave').dispatchEvent(new MouseEvent('click', { clientX: r.x + r.width * .6 })) })()`)
await page.played(80); check(true, 'a click in the shape plays from there'); await page.click('Stop playing')
await page.line(2); await page.says('Line 3 of 3'); await page.click('Send 2 of 3')
const { code, out } = await ask.ended
check(code === 0 && out.status === 'done' && out.lines.length === 3, 'the agent gets its answer')
const [first, second, third] = out.lines
check(first.file === join(work, 'takes/01.wav') && existsSync(first.file) && first.seconds > 5 && first.as_written === true && first.other_takes.length === 1 && existsSync(join(out.takes_folder, first.other_takes[0])) && !('heard' in first), `the take that was put back, with the other one kept: ${first.seconds} s`)
check(second.as_written === false && second.accepted === true && second.line === 'Ehh, no.' && !!second.heard, `a reworded line: ${second.heard}`)
check(third.file === null && !('other_takes' in third) && !existsSync(join(work, 'takes/03.wav')), 'a line without a take')
const sound = samples(first.file)
check(sound.rate === 48000 && sound.channels === 1 && sound.bits === 24, `48 kHz, mono, 24 bits, ${first.lufs} LUFS`)
await page.says('All done.')
const kept = () => page.js(`new Promise(r => { const o = indexedDB.open('takes', 1); o.onsuccess = () => { const t = o.result.transaction(['takes','parts']); const a = t.objectStore('takes').count(), b = t.objectStore('parts').count(); t.oncomplete = () => { o.result.close(); r(a.result + b.result) } } })`)
check(await kept() === 0, 'nothing is left on the device once the Mac has it')

// The page is still open, so the next request shows up there by itself. Not now is an answer too.
const no = recorder('ask', 'Something else.')
await page.says('Something else.'); await page.click('Not now')
const said = await no.ended
check(said.code === 3 && said.out.status === 'declined' && said.out.lines[0].file === null && said.err.includes('the page that is open now'), 'Not now: exit code 3, and no second page')

const icon = await page.js(`fetch(document.querySelector('link[rel=icon]').href).then(async got => got.status + got.headers.get('content-type') + (await got.text()).includes('<svg'))`); check(icon === '200image/svg+xmltrue', `the icon is there: ${icon}`)
finish(page)
