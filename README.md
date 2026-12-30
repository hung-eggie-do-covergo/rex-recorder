![rex-recorder: your voice, whenever an agent needs it](docs/banner.png)

# rex-recorder

**Your voice, whenever an agent needs it.** Local-first, open source, and in any Rex session.

Your agent makes a video, a demo or an app, and a line in it should be in your voice. It asks for the line, the recorder opens on
the iPad or MacBook in front of you, and you say it. When you tap **Send**, the agent gets the sound and goes on.

You can listen back, say it again, and choose the take you like best. The Mac listens along and marks the words that weren't clear.

## Good to know

**It only works with [Rex](https://www.superlogical.com/rex).** Rex carries the page to the device you are holding, and tells you which agent is waiting.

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

Three tools for the moments when an agent needs you. Each works alone. Together they take turns, so no page opens over what you are doing.

- **[rex-browser](https://github.com/hung-eggie-do-covergo/rex-browser):** a browser that you and your agents share. The recorder can be a tab in it.
- **rex-recorder:** your voice, whenever an agent needs it.
- **[rex-dailies](https://github.com/hung-eggie-do-covergo/rex-dailies):** watch a draft video, point at the frame, and your agent gets the note. You can say a line again right there.

## License

[Apache-2.0](LICENSE). The package also has the licenses of the Rust libraries in the program. Not affiliated with Superlogical, Anthropic or Apple.
The dinosaur in the logo is based on the one of Rex.
