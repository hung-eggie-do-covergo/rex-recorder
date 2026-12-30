// Everything by key, as in Say It, with changed words and another microphone.
import { browser, check, finish, recorder, sleep, speech } from './tools.mjs'

const device = await browser(speech('voice', 'Hello from the desk.', { lead: 1.2, tail: 4 }))
const ask = recorder('ask', 'Hello from the desk.', 'Something wrong here.', 'Hello from the desk.', '--out', 'takes'), page = await device.open(await ask.link)
await page.says('Line 1 of 3'); await page.key(' '); await page.word('Wait…'); await page.key(' '); await page.says('Too short, so not saved')
await page.key(' '); await page.word('Speak'); await sleep(700); await page.key('Escape'); await page.says('Thrown away.'); check(await page.js(`document.getElementById('play').disabled`), 'esc throws the running take away')
await page.key(' '); await page.word('Speak'); await sleep(2000); await page.key(' '); await page.word('Saved'); await page.says('Every word came out clear', 15_000)
await page.key(' '); await page.says('Line 2 of 3'); await page.word('Speak'); check(true, 'Space records, stops, and records the next line')
await sleep(2000); await page.key(' '); await page.word('Saved'); await page.says('Some words were unclear', 15_000)

// Words that are changed to what was said need no new take.
await page.key('e'); await page.js(`document.querySelector('#edit textarea').value = ''`); await page.key(' '); check(await page.js(`document.getElementById('word').textContent`) === 'Saved' || await page.js(`document.getElementById('word').textContent`) === 'Ready', 'Space in the words is only a space')
await page.js(`document.querySelector('#edit textarea').value = 'Something quite different.'`); await page.click('Save words'); await page.says('Something quite different.'); await page.says('Words changed since this take', 15_000); check(true, 'changed words ask for a new take')
await page.key('e'); await page.js(`document.querySelector('#edit textarea').value = ' Hello from  the desk. '`); await page.click('Save words'); await page.says('The words match your take.', 15_000); check(true, 'words that match the take need no new one')
await page.key('e'); await page.key('x'); await page.key('Escape'); check(await page.js(`document.getElementById('text').textContent`) === 'Hello from the desk.', 'esc leaves the words as they were')

await page.key('ArrowRight'); await page.says('Line 3 of 3'); await page.key('ArrowLeft'); await page.says('Line 2 of 3'); await page.key('p'); await page.played(3); check(true, 'P plays'); await page.key('p')
await page.key('r'); await page.word('Speak'); await sleep(1500); await page.key(' '); await page.word('Saved'); await page.says('Takes (2)'); check(true, 'R records again, and the earlier take is kept')

// Another microphone, and then it is unplugged.
await page.key('ArrowRight'); await page.says('Line 3 of 3')
const mics = await page.js(`[...document.querySelectorAll('#mic option')].map(({ textContent }) => textContent)`); check(mics.join() === 'Same as the Mac (Desk Microphone),Desk Microphone,Headset', `microphones: ${mics}`)
await page.js(`(() => { const list = document.getElementById('mic'); list.value = 'b2'; list.onchange() })()`); await page.key(' '); await page.word('Speak'); check(await page.js('window.asked') === 'b2', 'it records with the one that was picked'); await page.key('Escape'); await page.says('Thrown away')
await page.js(`window.unplugged = 'b2'`); await page.key(' '); await page.says('That microphone is gone'); await page.key(' '); await page.word('Speak'); check(await page.js('window.asked') === 'usual', 'when it is gone, it says so and takes the usual one')
await sleep(2000); await page.key(' '); await page.word('Saved'); await page.says('Every word came out clear', 15_000); await page.key(' '); await page.says('That was the last line'); await page.click('Send')
const { code, out } = await ask.ended, [first, second] = out.lines
check(code === 0 && first.name === '01' && !('asked' in first) && first.as_written === true, 'the first line as the agent wrote it')
check(first.name === '01' && !('line' in first), 'what the agent knows already is left out'); check(first.speech.from > 0.9 && first.speech.from < first.speech.to && first.speech.to < first.seconds, `it says where the words are: ${JSON.stringify(first.speech)} of ${first.seconds} s`); check(second.line === 'Hello from the desk.' && second.asked === 'Something wrong here.' && second.as_written === true, 'the agent gets the new words, and what it asked')
finish(page)
