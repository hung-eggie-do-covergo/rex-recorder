![rex-recorder: your voice, whenever an agent needs it](docs/banner.png)

# rex-recorder

**Your voice, whenever an agent needs it.** Local-first, on your iPad or Mac, and in any Rex session.

Your agent makes a video, a demo or an app, and a line in it should be in your voice. It asks for the line, the recorder opens on
the iPad or MacBook in front of you, and you say it. When you tap **Send**, the agent gets the sound and goes on.

You can listen back, say it again, and choose the take you like best. The Mac listens along and marks the words that weren't clear.

## Good to know

**It only works with [Rex](https://www.superlogical.com/rex).** Rex carries the page to the device you are holding, and tells you which agent is waiting.

It is a prototype: one person has used it, on one Mac, a MacBook and an iPad.

- **Who can open the page:** only this Mac, and your own devices through Rex. The link has a secret in it, so don't share it.
- **Your voice stays with you.** Takes are kept on the Mac, the words are checked there by macOS, and nothing goes to a service.
- **Listen to a take before you use it.** Whether every bit of sound arrives was measured with made-up microphones only, not yet with a real one.

## Install

You need a Mac with Apple silicon and macOS 26 or newer. Only macOS 27 has been tried. You also need Rex, on this Mac and on the device you
want to speak into. There, turn on **Remote Control** in Rex's settings, which lets the Mac open a page.

With the package, `rex-recorder-macos-arm64.tar.gz`, in your Downloads:

```sh
mkdir -p ~/.local/share/rex-recorder ~/.local/bin ~/.claude/skills
cd ~/.local/share/rex-recorder
tar xzf ~/Downloads/rex-recorder-macos-arm64.tar.gz
ln -s "$PWD/rex-recorder" ~/.local/bin/
ln -s "$PWD/skill/rex-recorder" ~/.claude/skills/
```

The last line is for Claude Code. `~/.local/bin` has to be in your `PATH`, and an agent that already runs may need a new session.

If a browser downloaded the package, macOS may say that it can't check the file:

1. Run `rex-recorder --help`. When macOS stops it, click **Done**.
2. Open **System Settings > Privacy & Security**, scroll down to the message about rex-recorder, and click **Open Anyway**.
3. Run `rex-recorder --help` again and click **Open**. macOS won't ask after that.

**Update:** run the `cd` and `tar` lines again with the new package. The recorder changes to it by itself once nothing is being recorded.

**Uninstall:**

```sh
rm ~/.local/bin/rex-recorder ~/.claude/skills/rex-recorder
rm -r ~/.local/share/rex-recorder
```

Your takes are in `~/Library/Application Support/rex-recorder`. Delete that too if you don't want to keep them.

**Build it yourself:** with Rust and Xcode's command line tools, `./package.sh` makes the same package in `dist/`.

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

- [The reference](docs/reference.md): every option, what the agent gets, and the files
- [How it works](docs/design.md): the sound, the server, security, and working with the other tools

## Better together

Three tools for the moments when an agent needs you. Each works alone. Together they take turns, so no page opens over what you are doing.

- **[rex-browser](https://github.com/hung-eggie-do-covergo/rex-browser):** a browser that you and your agents share. The recorder can be a tab in it.
- **rex-recorder:** your voice, whenever an agent needs it.
- **rex-dailies:** watch a draft video, point at the frame, and your agent gets the note. You can say a line again right there.
