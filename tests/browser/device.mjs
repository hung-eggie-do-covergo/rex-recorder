// Plays the part of the device: a browser, and the port that Rex would forward to it. PORT is that port.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'

const pipe = (from, to, host) => net.createServer(near => {
  const far = net.connect(to, host); near.pipe(far).pipe(near)
  for (const side of [near, far]) { side.on('error', () => { near.destroy(); far.destroy() }); side.on('close', () => { near.destroy(); far.destroy() }) }
}).listen(from[1], from[0])
pipe(['127.0.0.1', Number(process.env.PORT)], Number(process.env.PORT), 'host.docker.internal')
pipe(['0.0.0.0', 9222], 9223, '127.0.0.1')
while (!existsSync('/voice.wav')) await new Promise(resolve => setTimeout(resolve, 50))

spawn('chromium', ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--user-data-dir=/profile', '--remote-debugging-port=9223', '--no-first-run',
  '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=/voice.wav', '--use-fake-ui-for-media-stream', 'about:blank'], { stdio: 'inherit' })
