// The whole page as a tab in the page of rex-browser. The pretend rex-browser-do says that it shows it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { around, browser, check, finish, folder, recorder, rexLog, sleep, speech, until } from './tools.mjs'

const log = () => readFileSync(rexLog, 'utf8'), idOf = link => new URL(link).searchParams.get('r')
writeFileSync(join(folder, 'bin/rex-browser-do'), `#!/bin/sh\necho "browser $@" >> '${rexLog}'\n`)
const ask = recorder('ask', 'Say this.', 'And say this.', '--on', 'iPad'), id = idOf(await ask.link)
await until(() => ask.err.includes('Shown on rex-browser.'), 'rex-browser to show it'); check(log().includes(`browser show-tab rex-recorder ${id} --on iPad`) && !log().includes('client.url.open'), 'it is a tab, and no second page opens')

const host = await around('width:1100px;height:800px'), device = await browser(speech('voice', 'Say this.', { lead: 1.3, tail: 1 }))
const open = async request => { const page = await device.open(`${host.url}?r=${request}&tab`); page.framed = true; return page }
const said = (page, type) => page.js(`said.filter(({ type }) => type === '${type}')`, true)
const front = on => page.js(`document.querySelector('iframe').contentWindow.postMessage({ app: 'rex-browser', type: 'front', on: ${on} }, location.origin)`, true)
let page = await open(id); await page.says('And say this.'); check((await said(page, 'ready'))[0].request === id, 'it says that it is ready'); const top = await page.js("document.querySelector('header').innerText"); check(top.includes('Line 1 of 2') && !top.includes('work') && top.includes('Not now'), 'the name is left to the page around it')

writeFileSync(join(folder, 'bin/rex-browser-do'), '#!/bin/sh\nexit 1\n')
const other = recorder('ask', 'For later.', '--now'); await until(() => other.err.includes('Shown on iPad.'), 'the other one to open'); check(log().includes('client.url.open'), 'without the tab it opens its own page')
check(!(await page.text()).includes('For later'), 'the tab shows only its own request')

await page.js(`window.refuse = 'NotAllowedError'`); await page.click('Record'); await page.says('may not use'); await sleep(300); check(!(await page.text()).includes('Open on'), 'without a microphone it offers no other device'); await page.js('window.refuse = undefined'); await page.click('Try again')
await page.word('Speak'); check((await said(page, 'recording')).at(-1).on === true, 'it says when it records'); await front(false); await sleep(1800); check(/Speak/.test(await page.text()), 'another tab in front ends no recording'); await front(true); await page.click('Stop and save'); await page.word('Saved'); check((await said(page, 'recording')).at(-1).on === false, 'and when it is over')

await page.click('Play'); await page.says('Stop'); await front(false); await page.says('Play'); check(!(await page.text()).includes('Stop'), 'but it plays nothing from behind')
await front(true); await page.js('document.activeElement.blur()', true); await sleep(100)

// The second take can't reach the Mac when they tap Send.
const places = () => page.js(`JSON.stringify(['send', 'record', 'change'].map(id => document.getElementById(id).getBoundingClientRect().top))`)
host.away = true; await page.click('Next'); await page.take(1.5); const before = await places(); host.server.closeAllConnections(); await page.says('answer. Go on'); check(await places() === before, 'the bar about the connection moves no button'); await page.click('Send'); await sleep(1500)
check(!(await said(page, 'done')).length && !ask.out, 'it is not done while a take is only on the device'); host.away = false
const { code, out } = await ask.ended; check(code === 0 && out.lines.every(line => line.file), 'then the agent gets both'); await until(async () => (await said(page, 'done')).length, 'it to be done', 12_000); await sleep(500)
check((await said(page, 'done')).length === 1 && !/waiting|Next|close this page/.test(await page.text()), `it says once that it is done: ${(await page.text()).slice(0, 60)}`)

page = await open(idOf(await other.link)); await page.says('For later.'); await page.click('Not now'); check((await other.ended).code === 3, 'Not now ends it'); await until(async () => (await said(page, 'done')).length, 'it to be done'); check(true, 'and closes the tab')
finish(page)
