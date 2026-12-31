# rex-recorder reference

For agents, and for whoever wants the details. [How it works](design.md) has the rest.

[Asking](#asking) · [The answer](#the-answer) · [Exit codes](#exit-codes) · [When the browser refuses the microphone](#when-the-browser-refuses-the-microphone) · [Files](#files) · [Environment](#environment)

## Asking

| Command | |
| --- | --- |
| `ask "LINE" "LINE"` | Asks for one or more lines, and waits until they are sent. |
| `wait [ID]` | Waits again after `ask` was cut off. |
| `live` | Keeps their voice line by line while they present in rex-browser, which runs it. |
| `language LANG` | Installs a language on this Mac, so that the words can be checked. |

- **Run it in the background.** It waits until they tap Send, which can take hours. If it is stopped, their takes are kept: `rex-recorder wait` in
  the same folder picks up the request, or `rex-recorder wait ID` from anywhere.
- **Keep stderr too.** It has the ID of the request, the link to the page and the device it opened on.
- **Ask for all lines at once**, not one after another.
- **`--file`** has one line per row. Empty rows and rows that start with `#` are skipped. `intro | Hello there.` names that take `intro.wav`. The others are
  numbered by their place in the file.
- **`--out`** is a `.wav` file for one line, else a folder. It never replaces a file: if one is there, it says so before anybody is asked. Without
  `--out`, the answer has the path where rex-recorder keeps the take.
- **`--on "MacBook"`** picks a device by a part of its name in Rex, and `--on here` is this Mac's own browser. Without it, the page opens on the
  device that connected to Rex last. If none is there, it keeps trying.
- **`--lang vi-VN`** is the language of the lines, for comparing the words. Without it, `en-US`. Run `rex-recorder language vi-VN` once to install one. If this
  Mac can't check a language, recording works all the same, and `not_checked` says why.
- **`--no-open`** opens nothing and only prints the link. **`--now`** opens at once, even while they are busy with something else: only for when they asked for it.

## The answer

JSON on stdout, one row for each line, and everything else on stderr:

```json
{"status":"done","takes_folder":"/path/requests/4e4823","lines":[
{"name":"01","file":"/path/takes/01.wav","seconds":4.61,"lufs":-18.2,"original":"/path/requests/4e4823/01-take1.wav","gain_db":13.9,"speech":{"from":1.42,"to":4.1},"as_written":true},
{"name":"02","file":"/path/takes/02.wav","seconds":3.9,"lufs":-18.3,"original":"/path/requests/4e4823/02-take2.wav","gain_db":13.2,"speech":{"from":1.31,"to":3.4},"as_written":false,"line":"We spun up three servers.","heard":"We spun up 4 servers.","other_takes":["02-take1-level.wav"]}
]}
```

What is as expected is left out, as agents pay for every word. These are only there when they apply:

- **`as_written: false`**, with `line` and `heard`. It is not an error: people reword a line while they say it. Take `heard` as the new text if it makes sense. It can
  also be a word that was heard wrong, such as "Ehh" as "Uh". If nearly everything differs, they said something else: ask them, don't replace the line.
- **`not_checked`** is there instead of `as_written`, and says why the words were not compared.
- **`asked`**: they changed the words of the line. It has yours, and `line` has theirs: use those in your script.
- **`accepted: true`**: some words were unclear or the sound had a problem, and they said that the take is fine as it is.
- **`problems`**, with the `microphone`: too loud, almost no sound, dropouts, missing seconds, cut off before Stop, a Bluetooth microphone, sound that the browser changed, or a
  rate other than 48 kHz. They saw the same words and sent it anyway, so ask before you ask for it again.
- **`other_takes`**: their earlier or later tries, oldest first, in `takes_folder`. They chose `file` over these.
- **`file: null`**: they skipped that line. After **Not now** that is so for all lines, and `status` is `declined`.
- **`not_copied`**: why the take isn't in `--out`. `file` is where it is.

### Good to know about a take

**To have one line said again**, ask for only that line with a new `--out`.

**Every take starts with the quiet room**: a second before the page says Speak, plus the time until they do. It helps to remove noise. `seconds` includes it.
`file` is made as loud as a draft, about -18 LUFS by its spoken part: one gain for the whole take, at most 36 dB, and a limiter only for
peaks that would go over -1.5 dB. `original` is the take as it was recorded, untouched, and `gain_db` the gain.
`speech` says where the words start and end in the file, in seconds. It is found by loudness, so leave a little room around it. It is missing if nothing stands out from the room.

## While they present

`rex-recorder live --out takes/` opens nothing. The first line on stdout is `{"id":"4e4823"}`, and the answer comes when the presentation is over. rex-browser runs it and shows the
strip, see [how it works](design.md#beside-a-presentation). `--out` is a folder, and `--lang` is as with `ask`. The answer is the one above, with these differences:

- **The lines** are those that were on the screen while it recorded, named `01`, `02` and so on in the order they were first said. Each row has its `line`, also with `as_written: true`.
- **A line said twice** has the last take in which they said something. The others are in `other_takes`.
- **`file: null`**: nothing was said, or it was no louder than the room. What was recorded is in `other_takes`.
- **Use only `speech`:** a take has about a second of the lines before and after it, so that no word is lost. `speech` and `heard` leave those out, as far as there was a pause between them.
- **Stopped early**, it has what was said until then. Exit code 3 means that nothing was recorded.

If it was cut off, `rex-recorder wait ID` gets the answer. `wait` without the ID doesn't find it.

## Exit codes

| Exit code | |
| --- | --- |
| 0 | They sent it. Lines may be skipped |
| 3 | They tapped **Not now**, or presented without recording. Don't ask again by yourself |
| 1 | Something went wrong, told on stderr |
| 2 | Wrong use. This command asked nobody |

## When the browser refuses the microphone

The page says so, and offers the ways that are left: open it on another device that has Rex, with one tap, or copy the link into Safari on the same iPad.
Takes that were recorded so far are kept.

## Files

All of it is in `~/Library/Application Support/rex-recorder`:

| | |
| --- | --- |
| `requests/ID` | One folder for each request, with every take as it was recorded, and the louder one with `-level` in its name. Delete old ones by hand while the server isn't running. |
| `server.log` | What went wrong, such as why a microphone didn't start. |
| `secret`, `port` | What the link is made of. |

## Environment

For tests: `REX_RECORDER_HOME` is another folder for all of this, `REX_RECORDER_PORT` another port than 47393, and `REX_WAITING_HOME` another
folder for the shared queue.
