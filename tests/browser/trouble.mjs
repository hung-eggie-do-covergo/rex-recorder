// The page dies while recording, the connection drops, and the microphone is taken away. No take may get lost.
import { browser, check, finish, recorder, sleep, speech, until } from './tools.mjs'

const device = await browser(speech('voice', 'This take has to survive whatever happens to the page.', { lead: 0.3, tail: 6 }))
const ask = recorder('ask', 'First.', 'Second.', 'Third.', '--out', 'takes'), link = await ask.link
let page = await device.open(link)

await page.says('First.'); await page.click('Record'); await page.word('Speak'); await sleep(2500); await device.crash()
page = await device.open(link)
await page.says('The recording was cut off before Stop'); await page.says('Something is wrong with the sound'); await page.says('Takes (1)')
check(true, 'a recording that was going on when the browser died is there when the page opens again')
await page.take(2); await page.says('Takes (2)')
check(await page.js(`!!document.querySelector('#takes li:first-child .good')`), 'a new take takes its place')

await page.click('Next'); await page.says('Second.'); await page.click('Record'); await page.word('Speak'); device.line.cut()
await page.says("The Mac doesn't answer. Go on"); await sleep(1000); await page.click('Stop and save'); await page.word('Saved'); await page.says('Sending it to the Mac')
check(true, 'recording goes on without a connection, and the take waits on the device')
check(await page.js(`[...document.querySelectorAll('#wave i')].some(bar => bar.offsetHeight > 10)`), 'its shape shows without the Mac'); await page.click('Play'); await page.played(3); check(!(await page.text()).includes("can't play"), 'it plays back there too')
await device.crash(); page = await device.open(link).catch(() => page); device.line.mend(); page = await device.open(link)
await until(() => page.js(`document.querySelectorAll('#lines button').length === 3`), 'the lines'); await page.line(1); await page.says('Line 2 of 3'); await until(async () => /Takes \(1\)/.test(await page.text()) && !(await page.note()).startsWith('Sending'), 'the take to arrive')
check(true, 'it is sent once the Mac answers again, even after the browser died')

await page.click('Next'); await page.says('Third.'); await page.take(2)
await page.click('Record again'); await page.word('Speak'); await sleep(1000); await page.js(`microphone.dispatchEvent(new Event('ended'))`)
await page.says('cut off'); await page.says('Takes (2)')
check(await page.js(`!!document.querySelector('#takes li:last-child .good')`), 'a take that was cut off is kept, and does not replace a whole one')
await page.click('Record again'); await page.word('Speak'); await sleep(1000); await page.js(`microphone.hold()`); await sleep(1500); await page.click('Stop and save'); await page.says('seconds are missing')
check(true, 'a microphone that quietly stops is noticed'); await page.takes(3); await page.js(`document.querySelector('#takes li:last-child .pill').click()`); await until(() => page.js(`!!document.querySelector('#takes li:last-child .good')`), 'the first take'); await page.key('Escape')
await page.click('Send')
const { code, out } = await ask.ended
check(code === 0 && out.lines.every(({ file }) => file) && out.lines[0].other_takes.length === 1 && out.lines[2].other_takes.length === 2, 'the agent gets all three, with every other take')
finish(page)
