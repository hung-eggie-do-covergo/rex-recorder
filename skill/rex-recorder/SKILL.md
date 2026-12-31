---
name: rex-recorder
description: Get the user's own voice as a sound file. They say your lines on their iPad or Mac, and you get the takes. Use when a video, demo or app needs a line, voice-over or retake spoken by the user, or for "rex-recorder".
---

```bash
rex-recorder ask "First line." "Second line." --out takes/     # one line: --out take.wav; many: --file lines.txt
```

Run it in the background, with all lines at once: it returns when they tap Send, maybe hours later. If it was cut off, run `rex-recorder wait` in the same folder. Also: `--lang vi-VN`, `--on MacBook`.

It prints JSON. `as_written: true` means they said the line. Most other fields are only there when they apply:

- `as_written: false`: they said `heard`, not `line`. If it makes sense, use it as the new text and tell them. If it is something else entirely, ask.
- `not_checked`: why the words were not compared.
- `asked`: your words, which they changed to `line`. Update your script.
- `problems`: with the sound. They saw them and sent it anyway, so ask before you want a retake.
- `accepted: true`: they said the take is fine as it is.
- `file: null`: skipped. `other_takes`: other tries, in `takes_folder`.

Exit code 3: they tapped Not now. Don't ask again by yourself.
While they present in `rex-browser`, it keeps their voice line by line (`rex-recorder live`, which `rex-browser` runs). Use such a take only from `speech.from` to `speech.to`: around it are the words of other lines.
For notes on a draft video use `rex-dailies`, for a website or a sign-in `rex-browser`.
Takes start with a second or more of quiet room. `speech` has where the words start and end, in seconds.
