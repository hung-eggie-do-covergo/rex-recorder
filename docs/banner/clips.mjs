// The second clip in the README, docs/again.gif: the real page and program, with a made-up voice, made-up lines and a scripted agent.
//   WORK=dino-video PROGRAM=target/release/rex-recorder MINUTES=3 node docs/banner/clips.mjs OUT.gif
// The first one, docs/ask.gif, was filmed on an iPad.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { browser, finish, folder, pretend, recorder, sleep, speech, until } from '../../tests/browser/tools.mjs'

const [out] = process.argv.slice(2), words = 'Every good story starts with a dinosaur.', [width, height] = [660, 455]
const asks = '<i>&gt;</i> The intro needs a line in my voice', command = `● rex-recorder ask "${words}" --out intro.wav`
const right = speech('right', words, { lead: 1.5 }), wrong = speech('wrong', 'Every good story starts with a dinner sore.', { lead: 1.5 })
const run = recorder('ask', words, '--out', 'intro.wav'), page = await (await browser(wrong)).open(await run.link, [width, height], true)
await page.size(width, height, true, 900 / width); await page.says(words)

// The agent's terminal lies over the page like a sheet, and a dot shows where somebody taps.
await page.js(`{ document.body.insertAdjacentHTML('beforeend', '<style>#agent{position:fixed;inset:0;z-index:98;background:#161618;color:#e8e8ea;font:15px/1.6 ui-monospace,Menlo,monospace;padding:26px 28px;transition:translate .5s cubic-bezier(.3,0,.1,1)}#agent.away{translate:0 -100%}#agent p{margin:0 0 14px;white-space:pre-wrap;padding-left:22px;text-indent:-22px}#agent .me{background:#ffffff14;border-radius:8px;padding:8px 12px 8px 34px}#agent .run{color:#a5a5ab}#agent i{font-style:normal;color:#ff9a62}#dot{position:fixed;z-index:99;left:0;top:0;width:30px;height:30px;margin:-15px;border-radius:50%;background:#ffffff4d;border:2px solid #fff;box-shadow:0 1px 6px #0009;pointer-events:none;opacity:0;transition:translate .55s cubic-bezier(.3,0,.2,1),scale .12s,opacity .25s}#dot.down{scale:.7;background:#ffffffa6}</style><div id=agent></div><div id=dot style="translate:${width * 0.7}px ${height * 0.8}px"></div>') }`)
const write = (kind, text) => page.js(`{ const p = document.createElement('p'); p.className = '${kind}'; p.innerHTML = ${JSON.stringify(text)}; document.getElementById('agent').append(p) }`)
const sheet = away => page.js(`document.getElementById('agent').classList.toggle('away', ${away})`)
async function tap(name) {
  // Not a real click: Chrome loses some of those while it takes pictures.
  const button = `[...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent) === ${JSON.stringify(name)} && !b.disabled && b.offsetParent)`
  const spot = await until(() => page.js(`(() => { const b = ${button}; if (!b) return; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`), name)
  await page.js(`{ const { style } = document.getElementById('dot'); style.opacity = 1; style.translate = '${spot[0]}px ${spot[1]}px' }`); await sleep(650)
  await page.js(`document.getElementById('dot').classList.add('down')`); await sleep(120); await page.js(`${button}.click()`); await page.js(`document.getElementById('dot').classList.remove('down')`)
}
const hide = () => page.js(`document.getElementById('dot').style.opacity = 0`)
/** The voice begins 1.5 seconds after the tap. */
async function say(button) { await tap(button); await sleep(300); await hide(); await page.word('Speak'); await sleep(3300); await tap('Stop and save'); await page.word('Saved'); await hide() }

// The clip is about the page, so the agent has already asked.
await write('me', asks); await write('run', command); await sheet(true); await sleep(600)
const shots = []; let filming = true
const film = (async () => { while (filming) { shots.push(Date.now()); await page.shot(`shot${shots.length - 1}`); await sleep(15) } })()
await sleep(700)
await say('Record')
await until(() => page.js(`document.querySelectorAll('#text u').length`), 'an underlined word', 15_000); await sleep(1800)
await page.js(`{ ${pretend(right)} }`); await say('Again')
await until(() => page.js(`!document.querySelectorAll('#text u').length && !/Listening|Checking/.test(document.body.innerText)`), 'the words to be checked', 15_000); await sleep(1200)
await tap('Send'); const { out: answer } = await run.ended; await sleep(700); await hide()
const [line] = answer.lines
await write('', `<i>●</i> Got it: intro.wav, ${line.seconds.toFixed(1)} seconds${line.as_written ? ', word for word' : ''}.`); await sheet(false); await sleep(1300)
await write('', '<i>●</i> It\'s in the video now.'); await sleep(500)
filming = false; await film

// Each picture stays until the next one, so that the clip runs at real speed. ffmpeg counts the last one twice: 2 seconds.
const at = i => join(process.env.SHOTS ?? folder, `shot${i}.png`), list = join(folder, 'list.txt')
writeFileSync(list, shots.map((time, i) => `file '${at(i)}'\nduration ${i + 1 < shots.length ? (shots[i + 1] - time) / 1000 : 1}`).join('\n') + `\nfile '${at(shots.length - 1)}'\n`)
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'fps=12,scale=900:620:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', out])
console.log(`${shots.length} pictures in ${((shots.at(-1) - shots[0]) / 1000 + 2).toFixed(1)} s`, JSON.stringify(line))
finish(page)
