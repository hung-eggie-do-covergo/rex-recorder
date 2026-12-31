// A throwaway browser with a WAV as its microphone, a pretend `rex`, and a rex-recorder with a home of its own.
// Chrome on a Mac makes macOS ask for the real microphone even with a pretend one, so there the page gets a stream made from
// the WAV. The sound tests need the browser's own microphone path, and use a Linux browser in a container:
//   docker build -t rex-recorder-test-device tests/browser
import { createHash } from 'node:crypto'
import http from 'node:http'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The Mac's own temporary folder is a link, and rex-recorder answers with real paths.
export const folder = realpathSync(mkdtempSync(join(process.env.TEST_FOLDER ?? tmpdir(), 'recorder-'))), sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const root = new URL('../..', import.meta.url).pathname
export const program = process.env.PROGRAM ?? join(root, 'target/debug/rex-recorder')
const started = [], boxes = []
// The server goes last, as an agent that still waits would start it again.
process.on('exit', code => { started.forEach(child => child.kill('SIGKILL')); try { process.kill(serverPid(), 'SIGKILL') } catch { };
  // Only its own folder, as others may be testing too. It stays when something failed.
  if (!code) try { rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { }
  if (boxes.length) try { docker('rm', '-f', ...boxes) } catch { } })
const minutes = Number(process.env.MINUTES ?? 2); setTimeout(() => { console.log(`Error: it took more than ${minutes} minutes`); process.exit(1) }, minutes * 60_000).unref()
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1))
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()

// The pretend rex writes down what it is asked, and opens nothing.
mkdirSync(join(folder, 'bin'))
export const rexLog = join(folder, 'rex.log'), work = join(folder, process.env.WORK ?? 'work')
mkdirSync(work); writeFileSync(rexLog, '')
writeFileSync(join(folder, 'devices.json'), JSON.stringify({ clients: [['client:mac', 'Sam’s MacBook Air', '21'], ['client:pad', 'iPad', '22']].map(([client_id, label, hour]) => ({ client_id, info: { kind: 'app', label }, connection_state: 'connected', connected_at: `2026-12-29T${hour}:00:00+07:00` })) }))
writeFileSync(join(folder, 'bin/rex'), `#!/bin/sh\necho "$@" >> '${rexLog}'\ncase "$1" in client) cat '${folder}/devices.json';; forward) echo '[]';; *) exit 0;; esac\n`)
writeFileSync(join(folder, 'bin/open'), `#!/bin/sh\necho "open $@" >> '${rexLog}'\n`)
// The real one is in ~/.local/bin, and would open on their own device.
writeFileSync(join(folder, 'bin/rex-browser-do'), '#!/bin/sh\nexit 1\n')
for (const name of ['rex', 'open', 'rex-browser-do']) chmodSync(join(folder, 'bin', name), 0o755)

export const port = 20000 + Math.floor(Math.random() * 20000)
const { REX_BLOCK, CLAUDE_JOB_DIR, ...clean } = process.env
export const env = { ...clean, PATH: `${join(folder, 'bin')}:${process.env.PATH}`, REX_RECORDER_HOME: join(folder, 'home'), REX_RECORDER_PORT: String(port), REX_WAITING_HOME: join(folder, 'waiting') }

/** Runs rex-recorder. `ended` gives { code, out, err }. */
export function recorder(...args) {
  const child = spawn(program, args, { env, cwd: work }), run = { child, out: '', err: '' }
  started.push(child)
  child.stdout.on('data', data => { run.out += data }); child.stderr.on('data', data => { run.err += data })
  run.ended = new Promise(resolve => child.on('close', code => resolve({ code, out: run.out.startsWith('{') ? JSON.parse(run.out.replace(/^{"id":.*\n/, '')) : run.out, err: run.err })))
  run.link = until(() => /http:\S+/.exec(run.err)?.[0], 'the link')
  run.link.catch(() => {})     // wait prints none
  return run
}
/** A page of another tool with the recorder in a frame. It passes the calls on, with the strict rules for scripts that rex-browser sets. */
export async function around(style) {
  const address = () => execFileSync(program, ['link'], { env, encoding: 'utf8' }).trim(), self = { away: false, target: address(), renew() { self.target = address() } }
  const server = http.createServer((near, answer) => {
    if (!near.url.startsWith('/r/recorder/')) return answer.writeHead(200, { 'content-type': 'text/html' }).end(near.url.startsWith('/r/') ? `<!doctype html><title>Around</title><body style="margin:0;background:#888"><iframe allow="microphone; autoplay; screen-wake-lock" style="border:0;${style}" src="recorder/${new URL(near.url, 'http://x').search}"></iframe><script>
      said = []; addEventListener('message', ({ data, source, origin }) => { const frame = document.querySelector('iframe'); if (origin !== location.origin || source !== frame.contentWindow) return; said.push(data); if (data.type === 'height') frame.style.height = data.height + 'px' })</script>` : '')
    const gone = () => { if (!answer.headersSent) answer.writeHead(502, { 'content-type': 'application/json' }).end('{"error":"The recorder is away"}'); else answer.destroy() }
    if (self.away) return gone()
    const far = http.request(self.target + near.url.slice('/r/recorder/'.length), { method: near.method, headers: { ...near.headers, host: new URL(self.target).host } }, async got => {
      got.on('error', gone)
      if (!got.headers['content-type']?.startsWith('text/html')) { answer.writeHead(got.statusCode, got.headers); return got.pipe(answer) }
      const page = Buffer.concat(await got.toArray()), [, script] = /<script type="module">([^]*?)<\/script>/.exec(page)
      // Without eval, except for this test, which reads the frame with it.
      answer.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': `script-src 'sha256-${createHash('sha256').update(script).digest('base64')}' blob: 'unsafe-eval'; object-src 'none'; base-uri 'none'` }).end(page)
    })
    far.on('error', gone); near.pipe(far); answer.on('close', () => far.destroy())
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return Object.assign(self, { server, url: `http://localhost:${server.address().port}/r/` })
}
export const serverPid = () => Number(execFileSync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).trim())

export async function until(test, what, limit = 8000) {
  for (const end = Date.now() + limit; Date.now() < end; await sleep(50)) { const value = await test(); if (value) return value }
  throw new Error(`Waited in vain for ${what}`)
}
let bad = 0
export function check(ok, what) { console.log(ok ? 'ok  ' : 'BAD ', what); if (!ok) bad++ }
/** The last step. With the page, it also has to be free of errors. */
export const finish = page => { if (page) check(!page.errors.length, `no errors on the page ${page.errors}`); console.log(bad ? `${bad} failed` : 'all passed', folder); process.exit(bad ? 1 : 0) }

/** Made speech with a little hiss, as a real room is never completely silent. */
export function speech(name, text, options = {}) {
  const file = join(folder, `${name}.wav`), raw = join(folder, `${name}-raw.wav`), { lead = 2, tail = 3, rate = 48000, gain = 0, hiss = 0.0006 } = options
  execFileSync('say', ['-o', raw, `--data-format=LEI16@${rate}`, text])
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', raw, '-f', 'lavfi', '-i', `anoisesrc=r=48000:a=${hiss}:c=white:s=1`, '-filter_complex',
    `[0]volume=${gain}dB,adelay=${lead * 1000},apad=pad_dur=${tail},aresample=48000[a];[a][1]amix=inputs=2:duration=first:normalize=0`, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', file])
  return file
}

/** What takes the place of the microphone in the page. `window.refuse` is an error it answers with instead. */
export const pretend = sound => `const inputs = [['default', 'Speaker', 'audiooutput'], ['default', 'Default - Desk Microphone'], ['a1', 'Desk Microphone'], ['b2', 'Headset']].map(([deviceId, label, kind = 'audioinput']) => ({ kind, deviceId, label }))
navigator.mediaDevices.enumerateDevices = async () => inputs.filter(({ deviceId }) => deviceId !== window.unplugged)
navigator.mediaDevices.getUserMedia = async ({ audio }) => {
  window.asked = audio.deviceId?.exact ?? 'usual'; if (window.unplugged === window.asked) throw new DOMException('', 'OverconstrainedError')
  if (window.refuse) throw new DOMException('', window.refuse)
  const context = new AudioContext({ sampleRate: 48000 }), source = context.createBufferSource(), end = context.createMediaStreamDestination()
  source.buffer = await context.decodeAudioData(Uint8Array.from(atob('${readFileSync(sound).toString('base64')}'), c => c.charCodeAt()).buffer)
  source.connect(end); source.start(); window.microphone = end.stream.getAudioTracks()[0]
  microphone.hold = () => context.suspend(); const stop = microphone.stop.bind(microphone); microphone.stop = () => { stop(); context.close() }
  return end.stream
}`

/** Stands in for the port that Rex forwards to the device. */
async function forward() {
  const open = new Set(); let cut = false
  const server = net.createServer(near => {
    if (cut) return near.destroy()
    const far = net.connect(port, '127.0.0.1'), both = [near, far]
    near.pipe(far).pipe(near)
    for (const side of both) { open.add(side); side.on('error', () => {}); side.on('close', () => { open.delete(side); both.forEach(other => other.destroy()) }) }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return { port: server.address().port, cut: () => { cut = true; open.forEach(side => side.destroy()) }, mend: () => { cut = false } }
}

export async function browser(sound, { box = false } = {}) {
  let address, crash, mic, line
  if (box) {
    const name = `rex-recorder-test-${port}-${boxes.length}`
    boxes.push(name)
    // The limit keeps it from taking memory that other containers on this computer need.
    docker('run', '-d', '--name', name, '--memory=700m', '--memory-swap=700m', '--cpus=1.5', '--add-host=host.docker.internal:host-gateway', '-e', `PORT=${port}`, '-p', '127.0.0.1::9222', 'rex-recorder-test-device')
    docker('cp', '-q', sound, `${name}:/voice.wav`)
    address = `http://${docker('port', name, '9222').split('\n')[0]}`
    await until(() => fetch(`${address}/json/version`).then(({ ok }) => ok, () => false), 'the browser')
  } else {
    mic = pretend(sound); line = await forward()
    const profile = join(folder, `chrome-${started.length}`), active = join(profile, 'DevToolsActivePort'); let child
    const start = async () => {
      rmSync(active, { force: true })
      child = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--disable-audio-output', '--use-mock-keychain', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' })
      started.push(child)
      await until(() => existsSync(active) && readFileSync(active, 'utf8').includes('\n'), 'Chrome')
      address = `http://127.0.0.1:${readFileSync(active, 'utf8').split('\n')[0]}`
    }
    await start()
    crash = async () => { child.kill('SIGKILL'); await new Promise(resolve => child.once('close', resolve)); await start() }
  }
  return {
    crash, line,
    async open(link, size = [1180, 820], dark = false) {
      const target = await (await fetch(`${address}/json/new?about:blank`, { method: 'PUT' })).json(), socket = new WebSocket(target.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, address.replace('http', 'ws')))
      await new Promise(resolve => { socket.onopen = resolve })
      const answers = new Map(), errors = []; let last = 0
      socket.onmessage = ({ data }) => {
        const { id, result, error, method, params } = JSON.parse(data)
        if (id) { answers.get(id)(error ? Promise.reject(new Error(error.message)) : result); answers.delete(id) }
        else if (method === 'Runtime.exceptionThrown') errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
      }
      const send = (method, params = {}) => new Promise(resolve => { answers.set(++last, resolve); socket.send(JSON.stringify({ id: last, method, params })) })
      // With `framed`, everything happens in the frame that the page has.
      const js = async (text, top) => {
        const expression = page.framed && !top ? `document.querySelector('iframe')?.contentWindow.eval(${JSON.stringify(text)})` : text
        const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (exceptionDetails) throw new Error(exceptionDetails.exception?.description); return result.value }
      const page = {
        framed: false, js, errors, size: (w, h, night, dots = 1) => Promise.all([send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dots, mobile: false }), send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: night ? 'dark' : 'light' }] })]),
        /** A real click, at the middle of the button. `during` runs while it is held down. */
        async click(name, during) {
          const spot = await until(() => js(`(() => { const b = [...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent) === ${JSON.stringify(name)} && !b.disabled && b.offsetParent); if (!b) return; const r = b.getBoundingClientRect(), f = frameElement?.getBoundingClientRect() ?? { x: 0, y: 0 }; return [f.x + r.x + r.width / 2, f.y + r.y + r.height / 2] })()`), `the button ${name}`)
          for (const type of ['mousePressed', 'mouseReleased']) { await send('Input.dispatchMouseEvent', { type, x: spot[0], y: spot[1], button: 'left', clickCount: 1 }); if (type === 'mousePressed') await during?.() }
        },
        /** A key as somebody presses it, such as ' ' or 'ArrowLeft'. */
        async key(key) { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key === ' ' ? 'Space' : key, text: type === 'keyDown' && key.length === 1 ? key : undefined, windowsVirtualKeyCode: { ' ': 32, Escape: 27, ArrowLeft: 37, ArrowRight: 39 }[key] ?? key.toUpperCase().charCodeAt() }) },
        /** The big word in the recorder: Ready, Wait…, Speak, Saved. */
        word: word => until(() => js(`document.getElementById('word').textContent === '${word}'`), `the word ${word}`),
        text: async () => await js("document.body?.innerText") ?? '', note: async () => await js("document.getElementById('note')?.textContent") ?? '',
        says: (text, limit) => until(async () => (await page.text()).includes(text), `the page to say “${text}”`, limit).catch(async error => { throw new Error(`${error.message}. It says: ${await page.text()} ${errors}`) }),
        async shot(name) { const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(process.env.SHOTS ?? folder, `${name}.png`), Buffer.from(data, 'base64')) },
        async take(seconds) { await page.click(await js(`document.getElementById('record').getAttribute('aria-label')`)); await page.word('Speak'); await sleep(seconds * 1000); await page.click('Stop and save'); await page.word('Saved'); await until(async () => !(await page.note()).startsWith('Sending'), 'the Mac to have it') },
        /** Opens or closes the list of takes. */
        takes: count => page.click(`Takes (${count})`),
        line: n => js(`document.querySelector('[data-key=line${n}]').click()`),
        /** Waits until the shape shows that this many of its 150 bars were played. */
        played: bars => until(() => js(`document.querySelectorAll('#wave .on').length > ${bars}`), 'playback'),
      }
      await send('Page.enable'); await send('Runtime.enable'); await page.size(...size, dark)
      if (mic) await send('Page.addScriptToEvaluateOnNewDocument', { source: mic })
      await send('Page.navigate', { url: line ? link.replace(`:${port}/`, `:${line.port}/`) : link })
      return page
    },
  }
}

export function samples(file) {
  const data = readFileSync(file), at = data.indexOf('data', 12, 'latin1') + 8, bits = data.readUInt16LE(34), size = bits / 8, out = new Float64Array(Math.floor((data.length - at) / size))
  for (let i = 0; i < out.length; i++) out[i] = data.readIntLE(at + i * size, size) / 2 ** (bits - 1)
  return { rate: data.readUInt32LE(24), channels: data.readUInt16LE(22), bits, data: out }
}
