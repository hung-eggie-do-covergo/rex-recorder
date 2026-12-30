// The banner of the rex tools, 2560 x 1280.
//   node banner.mjs LOGO.svg NAME "BOLD LINE" "GREY LINE" "GREY LINE" PAGE.png OUT.png
// PAGE.png is the real page, dark, taken at 760 x 540 with two dots per pixel, so 1520 x 1080.
// The rainbow edge isn't drawn here: in rex-browser's banner it is part of the page. See README.md.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [logo, name, bold, one, two, page, out] = process.argv.slice(2)
if (!out) { console.error('Use: node banner.mjs LOGO.svg NAME "BOLD" "GREY" "GREY" PAGE.png OUT.png'); process.exit(2) }
const text = value => value.replace(/[&<>]/g, c => `&#${c.charCodeAt()};`)
const html = `<!doctype html><meta charset=utf-8><style>
  * { box-sizing: border-box }
  body { margin: 0; width: 1280px; height: 640px; overflow: hidden; background: #111113; color: #f0f0f2; font-family: system-ui }
  .l { position: absolute; left: 72px; top: 50%; transform: translateY(-50%); width: 410px }
  .l svg { width: 132px; height: 132px; margin-left: -7px }
  h1 { font-size: 56px; letter-spacing: -.03em; margin: 16px 0 12px }
  p { font-size: 22px; line-height: 1.42; color: #a5a5ab; margin: 0 }
  b { color: #f0f0f2; font-weight: 600 }
  img { position: absolute; left: 520px; top: 62px; width: 726px; border-radius: 14px; box-shadow: 0 0 0 1px #ffffff24, 0 30px 70px #000 }
</style><div class=l>${readFileSync(logo, 'utf8')}<h1>${text(name)}</h1><p><b>${text(bold)}</b><br>${text(one)}<br>${text(two)}</p></div>
<img src="data:image/png;base64,${readFileSync(page, 'base64')}">`
const folder = mkdtempSync(join(tmpdir(), 'banner-'))
writeFileSync(join(folder, 'x.html'), html)
const { status } = spawnSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--user-data-dir=${folder}/p`, '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=2', '--window-size=1280,640', `--screenshot=${out}`, `file://${folder}/x.html`], { stdio: 'ignore', timeout: 30_000 })
rmSync(folder, { recursive: true, force: true, maxRetries: 9, retryDelay: 200 })
process.exit(status ?? 1)
