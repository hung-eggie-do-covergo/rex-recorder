// The browser refuses the microphone: the page says so and offers the other ways.
import { readFileSync } from 'node:fs'
import { browser, check, finish, recorder, rexLog, speech } from './tools.mjs'

const device = await browser(speech('voice', 'Now it works.', { lead: 1.3, tail: 1 })), ask = recorder('ask', 'Now it works.', 'And one more.')
const page = await device.open(await ask.link); await page.says('Now it works.')
await page.js(`window.refuse = 'NotAllowedError'`); await page.click('Record'); await page.says('This browser may not use the microphone.'); await page.says('Open on iPad')
await page.click('Open on Sam’s MacBook Air'); await page.says('Opened on Sam’s MacBook Air')
check(/client:mac do client\.url\.open url=http\S+\?r=\w+/.test(readFileSync(rexLog, 'utf8')), 'one tap opens it on another device')
await page.line(1); await page.says('Line 2 of 2'); check(true, 'the page still works after that'); await page.click('Back')
await page.js(`window.refuse = 'NotFoundError'`); await page.click('Record'); await page.says('No microphone here.')
await page.js(`window.refuse = undefined`); await page.click('Try again'); await page.click('Stop and save'); await page.says('Too short, so not saved')
check(await page.js(`document.querySelectorAll('#takes li').length`) === 0, 'Stop before Speak saves nothing')
await page.take(2); await page.click('Next'); await page.click('Send 1 of 2')
check((await ask.ended).code === 0, 'and then it records')
finish(page)
