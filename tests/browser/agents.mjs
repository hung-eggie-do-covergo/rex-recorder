// The agent is killed, the server is killed, and nobody has Rex open.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { browser, check, finish, folder, recorder, rexLog, serverPid, sleep, speech, until } from './tools.mjs'

const list = join(folder, 'devices.json'), devices = readFileSync(list)
writeFileSync(list, '{"clients":[]}')
const ask = recorder('ask', 'Say this.', '--out', 'take.wav'), link = await ask.link
await until(() => ask.err.includes('No device is connected to Rex'), 'it to say that nobody is there')
writeFileSync(`${list}.new`, devices); renameSync(`${list}.new`, list)
await until(() => ask.err.includes('Shown on iPad.'), 'it to try again'); check(readFileSync(rexLog, 'utf8').includes('client:pad do client.url.open'), 'it opens once a device is there')

const device = await browser(speech('voice', 'Say this.', { lead: 1.3, tail: 1 })), page = await device.open(link)
await page.says('Press Space, and wait'); ask.child.kill('SIGKILL')
await page.says("The agent isn't waiting right now"); check(true, 'the page tells when the agent is gone')
await page.take(2)
const again = recorder('wait'); await sleep(500)
const before = serverPid(); process.kill(before, 'SIGKILL')
await until(() => { try { return serverPid() !== before } catch { } }, 'a new server'); check(true, 'the server is started again by the agent that waits')
await until(() => page.js(`document.getElementById('lost').hidden`), 'the page to connect again', 12_000); await page.says('Takes (1)')
await page.click('Send')
const { code, out } = await again.ended
check(code === 0 && out.lines[0].file.endsWith('/work/take.wav') && out.lines[0].as_written === true, 'the agent that came back gets the take, where the first one wanted it')
const nothing = await recorder('wait').ended; check(nothing.code === 2 && nothing.err.includes('last answer again'), 'then there is nothing left to wait for')
await page.says('All done.'); const last = recorder('ask', 'Say this.', '--out', 'later.wav'); await page.says('Press Space, and wait'); last.child.kill('SIGKILL'); await page.says("isn't waiting"); await page.take(2); await page.click('Send'); await page.says('All done.')
const late = await recorder('wait').ended; check(late.code === 0 && late.out.lines[0].name === 'later' && late.out.lines[0].file.endsWith('/work/later.wav'), 'an answer that was sent while no agent ran is there for the next one')
finish(page)
