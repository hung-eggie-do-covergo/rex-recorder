// The queue that is shared with rex-browser and rex-dailies: one page after another, never on top of them, and Next leads to the other tool.
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { browser, check, env, finish, folder, recorder, rexLog, serverPid, sleep, speech, until } from './tools.mjs'

const queue = env.REX_WAITING_HOME, log = () => readFileSync(rexLog, 'utf8'), opened = () => log().split('client.url.open').length - 1
const mine = id => JSON.parse(readFileSync(join(queue, `rex-recorder-${id}.json`), 'utf8')), idOf = link => new URL(link).searchParams.get('r')
/** What the pretend rex-dailies writes. It asks for a review that is older than anything here. */
const review = (active, opened) => writeFileSync(join(queue, 'rex-dailies-02f5.json'), JSON.stringify({ app: 'rex-dailies', id: '02f5', title: 'Review <b>draft</b>', from: 'video', since: 1000, active, opened }))
writeFileSync(join(folder, 'bin/rex-dailies'), `#!/bin/sh\necho "dailies $@" >> '${rexLog}'\n`); chmodSync(join(folder, 'bin/rex-dailies'), 0o755)

mkdirSync(queue, { mode: 0o700 }); review(0, false)
const ask = recorder('ask', 'Say this.', '--out', 'take.wav'), link = await ask.link, id = idOf(link)
await until(() => ask.err.includes('busy with something else'), 'it to wait for its turn'); check(opened() === 0, 'something older that still has to open goes first')
await until(() => existsSync(join(queue, `rex-recorder-${id}.json`)), 'its own file'); const file = mine(id); check(file.app === 'rex-recorder' && file.id === id && file.title === 'Record a line' && file.from === 'work' && file.active === 0 && !file.opened && file.since > 1.7e12, `its own file: ${JSON.stringify(file)}`)
check((statSync(join(queue, `rex-recorder-${id}.json`)).mode & 0o777) === 0o600, 'only this user can read it')
review(Date.now(), true); await sleep(6000); check(opened() === 0, 'nothing opens while they are busy in another tool')
const now = recorder('ask', 'At once.', '--now'); await until(() => now.err.includes('Shown on iPad.'), 'the one that is asked for by themselves'); check(opened() === 1, 'unless they asked for it themselves'); now.child.kill()
await until(() => !existsSync(join(queue, `rex-recorder-${idOf(now.err.match(/http:\S+/)[0])}.json`)), 'its file to go'); check(true, 'the file goes when the agent is gone')
review(0, true); await until(() => ask.err.includes('Shown on iPad.'), 'its turn', 12_000); check(log().includes(`?r=${id}#on=iPad`), 'then it opens, and the page knows its device')
await until(() => mine(id).opened && mine(id).active > Date.now() - 20_000, 'the file to say so'); check(true, 'its file says that it is open')

const device = await browser(speech('voice', 'Say this.', { lead: 1.3, tail: 1 })), page = await device.open(`${link}#on=Sam%E2%80%99s%20MacBook%20Air`)
review(0, true); await page.says('Also waiting: Review <b>draft</b>'); check(true, 'the page says what else waits, as plain text')
await page.take(2); review(0, true); await page.click('Send'); await ask.ended; await page.says('All done.')
await until(() => existsSync(join(queue, 'rex-recorder-in-use.json')) && !existsSync(join(queue, `rex-recorder-${id}.json`)), 'the queue to change'); check(mine('in-use').title === '' && mine('in-use').active > Date.now() - 20_000, 'after Send they have a minute to tap')
await page.click('Next: Review <b>draft</b>'); await until(() => log().includes('dailies show-waiting 02f5 --on Sam’s MacBook Air'), 'the other tool to be asked'); check(true, 'Next opens the other tool on the same device')

// The other way around, as rex-dailies calls it.
const quiet = recorder('ask', 'And this.', '--no-open'), other = idOf(await quiet.link); await until(() => existsSync(join(queue, `rex-recorder-${other}.json`)), 'its file')
check(mine(other).opened, 'one that is not to be opened holds nobody up')
const shown = recorder('show-waiting', other, '--on', 'MacBook'); await new Promise(resolve => shown.child.on('close', resolve)); check(new RegExp(`client:mac do client.url.open url=\\S+r=${other}#on=Sam`).test(log()), 'show-waiting opens it on the device they are on')

// The server is replaced while an agent waits: the page they have open must still find the new one.
const before = serverPid(); process.kill(before); await until(() => { try { return serverPid() !== before } catch { } }, 'a new server'); check(!log().includes('forward'), 'the way from their device stays open when the server is replaced')
await until(() => existsSync(join(queue, `rex-recorder-${other}.json`)), 'its file again'); quiet.child.kill(); await until(() => !existsSync(join(queue, `rex-recorder-${other}.json`)), 'its file to go')
const last = serverPid(); process.kill(last); await until(() => log().includes('forward ls'), 'it to close the way'); check(true, 'and is closed when nobody waits')
finish(page)
