// Two agents at once, and wrong use.
import { join } from 'node:path'
import { browser, check, finish, recorder, speech, work } from './tools.mjs'

const device = await browser(speech('voice', 'From an agent.', { lead: 0.3, tail: 0.5 }))
// Two agents at once, asked at the same moment.
const one = recorder('ask', 'From the first agent.', '--out', 'one.wav'), two = recorder('ask', 'From the second agent.', '--out', 'two.wav')
const page = await device.open(await one.link); await two.link; await page.says('From the')
const firstIs = (await page.text()).includes('first agent') ? 'first' : 'second', other = firstIs === 'first' ? 'second' : 'first'
await page.take(1); await page.click('Send'); await page.says(`From the ${other} agent.`)
check((await page.note()).includes('This is the next one'), 'the second request comes after the first')
await page.take(1); await page.click('Send')
const both = await Promise.all([one.ended, two.ended])
check(both.every(({ code, out }, i) => code === 0 && out.lines[0].file === join(work, `${['one', 'two'][i]}.wav`)), 'each agent gets its own take')

// Wrong use is told before anybody is asked.
const taken = await recorder('ask', 'Again.', '--out', 'one.wav').ended
check(taken.code === 2 && taken.err.includes('exists already'), 'a file that exists is never replaced')
finish(page)
