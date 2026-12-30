// The picture of the page in the banner: the real program, a made-up voice and made-up lines. Then banner.mjs puts it in place.
//   WORK=dino-video SHOTS=FOLDER PROGRAM=target/release/rex-recorder node docs/banner/page.mjs     makes FOLDER/page.png
import { browser, finish, recorder, sleep, speech } from '../../tests/browser/tools.mjs'

const words = 'Every good story starts with a dinosaur.'
const run = recorder('ask', words, 'Then somebody hands it a microphone.', 'And it turns out to have a lovely voice.'), chrome = await browser(speech('voice', words, { lead: 1.6 }))
const page = await chrome.open(await run.link, [798, 567], true); await page.size(798, 567, true, 1520 / 798)     // from 761 on, no label breaks
await page.says(words); await page.click('Lines'); await page.click('Record'); await page.word('Speak'); await sleep(2100)
// The edge that rex-browser draws around a page, in the colours of the logo.
await page.js(`document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;inset:0;z-index:99;pointer-events:none;border:3px solid transparent;border-radius:14px;background:linear-gradient(45deg,#5cc4ff,#aa8bff 25%,#ce6efd 45%,#f16596 63%,#ff7943 80%,#ffc300) border-box;mask:linear-gradient(#000 0 0) padding-box exclude,linear-gradient(#000 0 0) border-box"></div>')`)
await page.shot('page'); await page.key('Escape')
finish(page)
