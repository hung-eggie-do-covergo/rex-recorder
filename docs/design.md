# How rex-recorder works

[In short](#in-short) · [The sound](#the-sound) · [Keeping a take](#keeping-a-take) · [The server](#the-server) · [Security](#security) ·
[With the other tools](#with-the-other-tools) · [The code](#the-code)

## In short

```
 agent ── rex-recorder ask ──┐
                             ├── a small server on the Mac
 you ── page ── Rex ─────────┘
```

1. The command starts the server if it doesn't run yet, and waits.
2. Rex forwards the server's port to your device and opens the page there.
3. The page records and sends each take. The Mac measures it, makes it louder and checks the words.
4. After **Send**, the command prints the answer and ends.

It is one program: Rust, with the page inside, and Swift for hearing the words.

## The sound

48 kHz, mono, 24-bit WAV. Echo cancellation, noise suppression and auto gain are off, and the answer says so if the browser kept one on.

- **Chrome with a microphone at 48 kHz:** the page takes the samples directly. In tests not one was lost.
- **Chrome with a microphone at another rate:** they go through Web Audio, at 48 kHz. In a test, Chromium put about 10 ms of silence in there now and
  then, about twice a minute. The recorder counts such holes and tells about them.
- **Safari, with a microphone at 48 kHz:** Safari's own recorder writes the plain samples, ten times a second, and the page takes them out of its MP4. In the
  Mac's WebKit with a made-up microphone, not one was lost in 200 seconds.
- **Safari otherwise, or an older one that can't write plain samples:** through Web Audio. With the made-up microphone, WebKit left out 0.7 seconds of each minute there,
  in small bits and with no silence in their place, so the recorder can't notice. `tests/webkit/mac.mjs` checks for this.

With a real microphone, an iPad's in Safari 27.2, neither way lost anything in one run of 30 seconds. A Mac's own hasn't been measured. `tests/webkit/real.mjs`
does that in half a minute: the device beeps and listens to itself.

**Loudness:** the louder file is at about -18 LUFS by its spoken part. It is one gain for the whole take, at most 36 dB, and a limiter only for peaks over
-1.5 dB. There is no gate and no noise removal, so the noise of the room gets louder too. If the voice is less than 20 dB above it, the page asks them to come nearer.

**The words** are compared with the line by macOS, on the Mac. Numbers and split words count as the same, such as "3" and "three", or "homelab" and "home lab".

## Keeping a take

A take is written to the device while it is recorded, and deleted there only after the Mac has it on disk with the same checksum. If the page, the connection, the agent or
the server dies, it is sent the next time the page opens.

## The server

One small server runs on the Mac, on port 47393, for all agents. It starts by itself and quits ten minutes after the last page and agent are gone. Two
requests at once come one after the other on the same page.

After an update, it ends by itself once nothing is being recorded, if an agent waits, who starts the new one at once, or if no page is open.

## Security

- **Only a link with a secret opens the page**, and only on `localhost`, so it is reachable through Rex and not from the network.
- The link is the same each time, so whoever has it and can reach the port can open the page. Rex only opens the port to your own devices.
- The page talks only to its own server.

## With the other tools

**Taking turns:** it takes turns with rex-browser and rex-dailies, if you have them. Each tool keeps a small file for each request in `~/Library/Application Support/rex-waiting`. A page opens
by itself only when nothing older waits and they weren't busy with another tool in the last minute. The page shows what else is waiting, and after Send a tap on **Next** opens it.
`ask --now` skips the turn, for when they asked for it themselves. The code is in `src/queue.rs`.

**As a tab of rex-browser:** each time a page would open, `rex-browser-do show-tab rex-recorder ID` gets to show it in its own page first,
at `?r=ID&tab`. If that fails or isn't there, the page opens by itself. In the tab it leaves out what waits elsewhere, and tells the page
around it `ready`, `recording` and `done`. `tests/browser/tab.mjs` shows it.

**Inside a draft of rex-dailies:** `ask --inside` opens nothing and isn't in the queue. rex-dailies shows the page small in a frame, at `?r=ID&inside`,
and passes its calls on to the address that `rex-recorder link` prints. That address has the secret in it, so it stays in rex-dailies's server.
The page tells the one around it `ready`, `height`, `recording`, `take`, `play`, `stop`, `playing`, `used` and `closed` by `postMessage`,
and hears `playing`, `quiet` and `room` (how tall it may be) from it: a take that the Mac has plays there, over the picture. `tests/browser/inside.mjs` shows all of it.

## The code

| | |
| --- | --- |
| `src/main.rs` | The commands |
| `src/server.rs` | The server: pages, takes, agents |
| `src/sound.rs` | Measuring a take and making it louder |
| `src/page.html` | The page |
| `src/hearing.rs`, `swift/Hearing.swift` | Checking the words |
| `src/rex.rs`, `src/queue.rs` | Rex, and the queue that the tools share |

### Tests

```sh
cargo test
tests/browser/run.sh          # the whole way in Chrome, with the failures: about a minute
tests/package.sh              # the package, installed, updated and removed by the README's own lines, in an empty home
```

They use a pretend `rex` and a home of their own, and open nothing on a device. Chrome gets a WAV in place of the microphone. The sound itself is compared in a Linux browser in
Docker, see `tests/browser/sound.mjs`, and WebKit on the Mac, see `tests/webkit/mac.mjs`.
