// Everything said before Stop has to be in the take, and every sample of it: with this microphone, WebKit's Web Audio leaves some out, and no silence shows it.
// Uses the Mac's own WebKit with its made-up microphone, in a very small window for a minute.
//   node tests/webkit/mac.mjs FOLDER-FOR-THE-APP [tab]
// With `tab` the page is in a frame of another page, as in rex-browser. For one long take: SECONDS=200 MINUTES=6
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { around, check, finish, folder, recorder, until } from '../browser/tools.mjs'

const app = join(process.argv[2], 'Mac.app'), program = join(app, 'Contents/MacOS/Harness'), log = join(folder, 'webkit.txt')
mkdirSync(join(app, 'Contents/MacOS'), { recursive: true })
execFileSync('swiftc', ['-swift-version', '5', new URL('./main.swift', import.meta.url).pathname, '-o', program], { stdio: 'ignore' })
writeFileSync(join(app, 'Contents/Info.plist'), '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>test.recorder.macharness</string><key>CFBundleExecutable</key><string>Harness</string><key>CFBundlePackageType</key><string>APPL</string><key>NSMicrophoneUsageDescription</key><string>Test with a made-up microphone</string><key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict></dict></plist>')
execFileSync('codesign', ['-s', '-', '-f', app], { stdio: 'ignore' }); writeFileSync(log, '')
const long = Number(process.env.SECONDS ?? 0), lengths = long ? [long * 1000, 2000] : [2000, 3400, 20_000], ask = recorder('ask', ...lengths.map(String), '--out', 'takes', '--lang', 'xx-XX')
const tab = process.argv[3] === 'tab', link = await ask.link, url = tab ? `${(await around('width:900px;height:700px')).url}${new URL(link).search}&tab` : link
const JS = `const sleep = ms => new Promise(r => setTimeout(r, ms)), $ = id => (${tab} ? document.querySelector('iframe').contentDocument : document).getElementById(id), word = async w => { for (let i = 0; i < 600 && $('word').textContent !== w; i++) await sleep(10); if ($('word').textContent !== w) throw new Error('no ' + w) }
  for (let i = 0; i < 100 && !$('text')?.textContent; i++) await sleep(100)
  const said = []
  for (const length of ${JSON.stringify(lengths)}) {
    // The page around it has just played a take. Real WebKit then refuses the microphone.
    if (${tab}) navigator.audioSession.type = 'playback'
    $('record').click(); await word('Wait…'); const began = Date.now(); await word('Speak'); await sleep(length); said.push((Date.now() - began) / 1000); $('record').click(); await word('Saved'); $('next').click(); await sleep(300)
  }
  $('send').click(); return JSON.stringify(said)`
execFileSync('open', ['-g', '-n', '--stdout', log, '--env', `URL=${url}`, '--env', `JS=${JS}`, app])
process.on('exit', () => { try { execFileSync('pkill', ['-f', program]) } catch { } })
const said = JSON.parse(await until(() => /RESULT success\((.*)\)/.exec(readFileSync(log, 'utf8'))?.[1], 'WebKit', 70_000 + long * 1000).catch(error => { throw new Error(`${error.message}: ${readFileSync(log, 'utf8')}`) })), { out } = await ask.ended
// The made-up microphone hums, and there is no voice and nothing high in it.
out.lines.forEach((line, i) => check(line.seconds >= said[i] && !line.problems?.some(problem => !/close to the noise|16 kHz/.test(problem)), `${said[i]} s until Stop, ${line.seconds} s in the take ${line.problems ?? ''}`))

// The made-up microphone beeps and hums the same every 2 seconds, so each sample is the same as the one 2 seconds later.
const longest = out.lines.reduce((a, b) => a.seconds > b.seconds ? a : b), sound = readFileSync(longest.original ?? longest.file).subarray(44), value = i => sound.readIntLE(i * 3, 3) / 2 ** 23, apart = 96_000
let other = 0, first
for (let i = 12_000; i + apart < sound.length / 3; i++) if (Math.abs(value(i) - value(i + apart)) > 0.002) { other++; first ??= i }
check(sound.length / 3 > 4 * apart && !other, `the sound goes on without a skip for ${longest.seconds} s${other ? `: ${other} samples differ, the first at ${(first / 48000).toFixed(2)} s` : ''}`)
finish()
