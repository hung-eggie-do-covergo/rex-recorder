// While an agent waits, its terminal in Rex says so. The terminal here is a pretend one.
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, env, finish, folder, recorder, until } from './tools.mjs'

const seen = join(folder, 'terminal'), terminal = spawn('script', ['-q', '-t', '0', seen, 'sleep', '25'], { stdio: 'ignore' })
const pid = await until(() => { try { return execFileSync('pgrep', ['-P', String(terminal.pid)], { encoding: 'utf8' }).trim() } catch { } }, 'the terminal')
const rex = join(folder, 'bin/rex'); writeFileSync(rex, readFileSync(rex, 'utf8').replace('case "$1" in', `case "$1" in block) echo '{"child":{"pid":${pid}}}';;`))
env.REX_BLOCK = 'block:test'
const ask = recorder('ask', 'Hello.', '--no-open'); await ask.link
const text = () => readFileSync(seen, 'latin1')
await until(() => text().includes('7501;state=blocked:id=rex-recorder'), 'the mark')
check(Buffer.from(/msg=([\w+/=]+)/.exec(text())[1], 'base64').toString().startsWith('Record a line: http://localhost:'), 'the terminal is marked as waiting, with the link')
ask.child.kill(); await until(() => text().includes('7501;state=clear:id=rex-recorder'), 'the mark to go'); check(true, 'and not any more once the agent is gone')
terminal.kill(); finish()
