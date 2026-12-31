![rex-recorder: your voice, whenever an agent needs it](docs/banner.png)

# rex-recorder

**Your voice, whenever an agent needs it.** Local-first, open source, and in any Rex session.

Your agent makes a video, a demo or an app, and a line in it should be in your voice. It asks for the line, the recorder opens on
the iPad or MacBook in front of you, and you say it. When you tap **Send**, the agent gets the sound and goes on.

You can listen back, say it again, and choose the take you like best. The Mac listens along and marks the words that weren't clear.

<table>
<tr>
<th width="50%">It asks, you say it, it gets the take</th>
<th width="50%">Not quite right? Say it again</th>
</tr>
<tr>
<td><img src="docs/ask.gif" alt="In Rex on an iPad, an agent asks for the line &quot;Every good story starts with a dinosaur.&quot;, and a page with it opens. A person taps the red button, waits for Speak and says it, and the wave moves with the voice. It says that every word came out clear. They tap Send, and the agent has intro.wav and puts it in the video."></td>
<td><img src="docs/again.gif" alt="A person says the line, and the page underlines the word dinosaur, as it heard &quot;dinner store&quot;. They tap Again and say it once more. Now every word is clear. They tap Send, and the agent gets the second take."></td>
</tr>
<tr>
<td valign="top"><em>A real iPad, without the waits and closer where the letters are small. The voice is made up, and a script taps and plays the agent.</em></td>
<td valign="top"><em>The real page in Chrome. The voice is made up here too, and says it wrong the first time. A script taps and plays the agent.</em></td>
</tr>
</table>

## Good to know

**It only works with [Rex](https://www.superlogical.com/rex).** Rex carries the page to the device you are holding, and tells you which agent is waiting.
It isn't made by the people behind Rex, and the dinosaur in the logo is based on theirs.

- **Who can open the page:** only this Mac, and your own devices through Rex. The link has a secret in it, so don't share it.
- **Your voice stays with you.** Takes are kept on the Mac, the words are checked there by macOS, and nothing goes to a service.
- **Listen to a take before you use it.** With a real microphone, only an iPad's was measured, once for 30 seconds: nothing was missing.

## Install

You need a Mac with Apple silicon and macOS 26 or newer (only macOS 27 has been tried), and Rex on this Mac and on the device you want to
speak into.

```sh
mkdir rex-recorder && cd rex-recorder
curl -L https://github.com/hung-eggie-do-covergo/rex-recorder/releases/latest/download/rex-recorder-macos-arm64.tar.gz | tar xz
```

Then let your agent use it, here Claude Code:

```sh
mkdir -p ~/.local/bin ~/.claude/skills
ln -s "$PWD/rex-recorder" ~/.local/bin/
ln -s "$PWD/skill/rex-recorder" ~/.claude/skills/
```

In Rex on the device you speak into, turn on **Remote Control** in the settings. That lets the Mac open a page there.

[More on installing](docs/install.md): downloading it by hand, building it, updating and uninstalling.

## Use

Ask your agent for something that needs your voice. It runs a command like this, and waits:

```sh
rex-recorder ask "Ehh, no." "And this is the second line." --out takes/
```

On your device:

1. Tap the red button and allow the microphone. **Wait for Speak**, then say the line.
2. Tap the button again to stop. The words that weren't clear are underlined.
3. Record it again, tap **It's fine**, or go on to the next line. **Takes** has all your tries.
4. Tap **Send**. **Not now** tells the agent to go on without you.

- **Change the words** if the line isn't how you would say it. The agent gets your version.
- **With a keyboard,** Space does nearly everything: record, stop, and on to the next line. R records again, P plays, E changes the words, and Esc throws the running take away.
- **You don't have to be loud.** Each take is brought to the same loudness, and the untouched one is kept beside it.
- **Nothing is lost** if the page closes or the connection drops. Your device keeps a take until the Mac has it.

## More

- [Installing](docs/install.md): by hand, from the source, updating and uninstalling
- [The reference](docs/reference.md): every option, what the agent gets, and the files
- [How it works](docs/design.md): the sound, the server, security, and working with the other tools

## Better together

Each tool works alone. Together they take turns, so no page opens over what you are doing.

<table>
<tr>
<td width="50%"><a href="https://github.com/hung-eggie-do-covergo/rex-dailies"><img src="docs/better-with-rex-dailies.png" alt="Better with rex-dailies: a draft video with a dinosaur and a coffee cup, and beside it the recorder, which says Speak"></a></td>
<td width="50%"><a href="https://github.com/hung-eggie-do-covergo/rex-browser"><img src="docs/better-with-rex-browser.png" alt="Better with rex-browser: the recorder as a tab in rex-browser, while a line is being recorded"></a></td>
</tr>
<tr>
<td valign="top"><a href="https://github.com/hung-eggie-do-covergo/rex-dailies">rex-dailies</a> shows you a draft video, and your agent gets your notes with the exact frame. In a note you can say a line again, and hear it in the draft.</td>
<td valign="top"><a href="https://github.com/hung-eggie-do-covergo/rex-browser">rex-browser</a> is a browser that you and your agents share. With it, the recorder opens as a tab there.</td>
</tr>
</table>

### Present once, and keep the film

Present a web app in rex-browser while your agent clicks through it, and turn on the strip at the bottom. It keeps your voice, one take for each line. Your agent films the demo again
with it, and the film opens in rex-dailies for your notes. One device is enough.

<img src="docs/present.gif" alt="In rex-browser, an agent works in a lamp shop's order. The person turns on the recorder's strip under the page, which lights up and says Recording. They say &quot;The total is wrong, so I fix it.&quot; and the level moves with the voice. They tap Next, the agent corrects the total, and they go on with &quot;Now it can go out.&quot; until the order is approved.">

*The real tools, sped up. The shop is made up, a script plays the person, and the voice is the Mac's.*

## License

[Apache-2.0](LICENSE). The package also has the licenses of the Rust libraries in the program. Not affiliated with Superlogical, Anthropic or Apple.
