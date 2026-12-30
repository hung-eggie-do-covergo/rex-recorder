// Does Safari leave out sound of a real microphone? One tap and 30 seconds: the device beeps four times a second and hears itself.
//   node tests/webkit/real.mjs [DEVICE]     DEVICE is a part of its name in Rex, or "here" for this Mac's Safari
//   node tests/webkit/real.mjs --self       checks the counting itself, without a device
// It records in both ways at once: Web Audio, which the recorder used until now, and Safari's own recorder. Keeps no sound.
import { execFileSync } from 'node:child_process'
import http from 'node:http'

const RATE = 48000, EVERY = 12000, LONG = 30
/** 20 ms from low to high, which stands out from any room. */
const beep = Float32Array.from({ length: 960 }, (_, i) => Math.sin(Math.PI * i / 960) ** 2 * Math.sin(2 * Math.PI * (600 * i / RATE + 3400 / 0.02 * (i / RATE) ** 2 / 2)))

/** Finds each beep, and where the time between them jumps and stays so: there sound is gone, or was added. */
export function skips(sound) {
  const like = at => { let sum = 0, size = 1e-12; for (let i = 0; i < 960; i++) { const value = sound[at + i] ?? 0; sum += value * beep[i]; size += value * value } return Math.abs(sum) / Math.sqrt(size * 360) }
  const best = (from, to) => { let top = [0, from]; for (let at = Math.max(0, from); at < to; at++) { const value = like(at); if (value > top[0]) top = [value, at] } return top }
  const places = []
  let [likeness, last] = best(RATE, RATE + EVERY)
  for (let number = 0; last + EVERY + 5000 < sound.length; number++) {
    if (likeness > 0.25) places.push([last - number * EVERY, last])
    const next = best(last + EVERY - 4000, last + EVERY + 4000)
    likeness = next[0]; last = likeness > 0.25 ? next[1] : last + EVERY
  }
  const wanted = Math.floor((sound.length - RATE) / EVERY) - 2, middle = list => list.map(([moved]) => moved).sort((a, b) => a - b)[list.length >> 1], jumps = []
  for (let i = 3; i + 3 <= places.length; i++) {
    const jump = middle(places.slice(i, i + 3)) - middle(places.slice(i - 3, i))
    if (Math.abs(jump) > 60) { jumps.push([places[i][1] / RATE, jump]); i += 2 }
  }
  return { heard: places.length, wanted, jumps }
}
function tell(name, sound) {
  const { heard, wanted, jumps } = skips(sound), seconds = (sound.length / RATE).toFixed(2)
  if (heard < wanted * 0.7) console.log(`${name}: ${seconds} s, but only ${heard} of about ${wanted} beeps were heard. Turn the sound up and try again.`)
  else if (!jumps.length) console.log(`${name}: ${seconds} s, nothing is missing.`)
  else console.log(`${name}: ${seconds} s, ${jumps.length} skips, ${Math.round(-jumps.reduce((sum, [, jump]) => sum + jump, 0) / 48)} ms missing. At ${jumps.slice(0, 8).map(([at, jump]) => `${at.toFixed(1)} s (${Math.round(-jump / 48)} ms)`).join(', ')}`)
  return { heard: heard >= wanted * 0.7, jumps: jumps.length }
}
const beeps = seconds => { const sound = new Float32Array(seconds * RATE); for (let at = 0; at + 960 < sound.length; at += EVERY) sound.set(beep, at); return sound }

if (process.argv[2] === '--self') {
  // A far speaker with an echo and noise, on a clock that runs a little differently.
  const played = beeps(LONG), room = Float32Array.from({ length: played.length }, (_, i) => { const at = Math.round(i * 1.00005); return 0.05 * (played[at] ?? 0) + 0.025 * (played[at - 700] ?? 0) + 0.01 * (Math.random() - 0.5) })
  const without = (at, size) => { const out = new Float32Array(room.length - size); out.set(room.subarray(0, at)); out.set(room.subarray(at + size), at); return out }
  const ok = [tell('whole', room).jumps === 0, tell('128 samples gone', without(500_000, 128)).jumps === 1, tell('2400 gone', without(700_000, 2400)).jumps === 1, !tell('silence', new Float32Array(LONG * RATE)).heard]
  console.log(ok.every(Boolean) ? 'all passed' : `failed: ${ok}`); process.exit(ok.every(Boolean) ? 0 : 1)
}

const page = `<!doctype html><meta name="viewport" content="width=device-width"><title>30 seconds of beeps</title>
<style>body{font:18px system-ui;max-width:26em;margin:15vh auto;padding:0 20px;color-scheme:light dark}button{font:inherit;padding:14px 28px;border-radius:12px}</style>
<p>Turn the sound up to about half, and take out earphones. The device beeps for 30 seconds and listens to itself.</p><button id="go">Start</button><p id="word" role="status"></p>
<script type="module">
const $ = id => document.getElementById(id), say = text => { $('word').textContent = text }
$('go').onclick = async () => { $('go').disabled = true; try {
  if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'
  const player = new Audio('beeps.wav'); player.load()
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1, sampleRate: 48000 } }), track = stream.getAudioTracks()[0]
  const context = new AudioContext({ sampleRate: 48000 }); await context.audioWorklet.addModule('tap.js')
  const tap = new AudioWorkletNode(context, 'tap', { channelCount: 1, channelCountMode: 'explicit' }), web = [], own = []
  tap.port.onmessage = ({ data }) => web.push(data); context.createMediaStreamSource(stream).connect(tap).connect(context.destination); await context.resume()
  const type = 'audio/mp4; codecs=pcm', can = window.MediaRecorder?.isTypeSupported(type), recorder = can && new MediaRecorder(stream, { mimeType: type })
  if (can) { recorder.ondataavailable = ({ data }) => own.push(data); recorder.start(100) }
  await player.play()
  for (let left = ${LONG}; left; left--) { say(left + ' seconds'); await new Promise(resolve => setTimeout(resolve, 1000)) }
  if (can) await new Promise(resolve => { recorder.onstop = resolve; recorder.stop() })
  player.pause(); track.stop(); context.close()
  await fetch('done?' + new URLSearchParams({ settings: JSON.stringify({ label: track.label, ...track.getSettings(), deviceId: undefined, groupId: undefined }), browser: navigator.userAgent, web: web.length * 128 * 4 }), { method: 'POST', body: new Blob([...web, ...own]) })
  say('Done. You can close this.')
} catch (error) { say(error.name + ': ' + error.message); fetch('failed', { method: 'POST', body: error.name + ': ' + error.message }) } }
</script>`
const tap = `registerProcessor('tap', class extends AudioWorkletProcessor { process([[sound]]) { if (sound) this.port.postMessage(sound.slice()); return true } })`
const wav = sound => { const out = Buffer.alloc(44 + sound.length * 2); out.write('RIFF', 0); out.writeUInt32LE(36 + sound.length * 2, 4); out.write('WAVEfmt ', 8); [[16, 4], [1, 2], [1, 2], [RATE, 4], [RATE * 2, 4], [2, 2], [16, 2]].reduce((at, [value, size]) => out.writeUIntLE(value, at, size), 16); out.write('data', 36); out.writeUInt32LE(sound.length * 2, 40); sound.forEach((value, i) => out.writeInt16LE(Math.round(value * 26000), 44 + i * 2)); return out }

/** The sound in the MP4 of Safari's recorder: plain numbers, in the mdat boxes. */
function plain(data) {
  const entry = data.indexOf('fpcm'), detail = data.indexOf('pcmC'), parts = []
  if (entry < 0 || detail < 0) return new Float32Array(0)
  const channels = data.readUInt16BE(entry + 20), little = data[detail + 8] & 1
  for (let at = 0; at + 8 <= data.length; at += data.readUInt32BE(at)) if (data.toString('latin1', at + 4, at + 8) === 'mdat') for (let i = at + 8, end = at + data.readUInt32BE(at); i < end; i += 4 * channels) parts.push(little ? data.readFloatLE(i) : data.readFloatBE(i))
  return Float32Array.from(parts)
}

const server = http.createServer(async (ask, answer) => {
  const { pathname, searchParams } = new URL(ask.url, 'http://localhost'), give = (type, body) => answer.writeHead(200, { 'content-type': type }).end(body)
  if (pathname === '/beeps.wav') {
    // Safari only plays what it can ask for in pieces.
    const all = wav(beeps(LONG + 5)), [, from, to] = /bytes=(\d+)-(\d*)/.exec(ask.headers.range ?? '') ?? []
    if (from === undefined) return give('audio/wav', all)
    const end = Math.min(to ? Number(to) : Infinity, all.length - 1)
    return answer.writeHead(206, { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${end}/${all.length}` }).end(all.subarray(Number(from), end + 1))
  }
  if (pathname === '/tap.js') return give('text/javascript', tap)
  if (ask.method !== 'POST') return give('text/html', page)
  const body = Buffer.concat(await ask.toArray()); give('text/plain', '')
  if (pathname === '/failed') { console.log(`It didn't start: ${body}`); process.exit(1) }
  const size = Number(searchParams.get('web')), copy = Uint8Array.from(body.subarray(0, size))
  console.log(searchParams.get('settings'), searchParams.get('browser'))
  const web = tell('Web Audio', new Float32Array(copy.buffer)), own = body.length > size ? tell('Safari\'s own recorder', plain(body.subarray(size))) : console.log('Safari\'s own recorder: this browser can\'t write plain sound.')
  setTimeout(() => process.exit(web.heard && own?.heard ? 0 : 1), 200)
})
await new Promise(resolve => server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', resolve))
const link = `http://localhost:${server.address().port}/`, device = process.argv[2]
if (process.env.PORT) console.log(link)
else if (device === 'here') execFileSync('open', ['-a', 'Safari', link])
else {
  const apps = JSON.parse(execFileSync('rex', ['client', 'ls', '--json'], { encoding: 'utf8' })), all = (apps.clients ?? apps).filter(({ connection_state, info }) => connection_state === 'connected' && info.kind === 'app').sort((a, b) => b.connected_at < a.connected_at ? -1 : 1)
  const found = all.find(({ info }) => !device || info.label.toLowerCase().includes(device.toLowerCase()))
  if (!found) { console.log(`No such device. Connected: ${all.map(({ info }) => info.label).join(', ') || 'none'}`); process.exit(1) }
  execFileSync('rex', ['-C', found.client_id, 'do', 'client.url.open', `url=${link}`]); console.log(`Open on ${found.info.label}. Tap Start there.`)
}
setTimeout(() => { console.log('Nobody tapped Start for 10 minutes.'); process.exit(1) }, 600_000).unref()
