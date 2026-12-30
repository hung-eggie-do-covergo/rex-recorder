# Install rex-recorder

You need a Mac with Apple silicon and macOS 26 or newer, and [Rex](https://www.superlogical.com/rex) on that Mac and on the device you want to
speak into, such as an iPad. Only macOS 27 has been tried.

[From the terminal](#from-the-terminal) · [By hand](#by-hand) · [From the source](#from-the-source) · [Set up Rex](#set-up-rex) ·
[Set up your agent](#set-up-your-agent) · [Check that it works](#check-that-it-works) · [Update](#update) · [Uninstall](#uninstall)

## From the terminal

Go to the folder where you want to keep it, then:

```sh
mkdir rex-recorder && cd rex-recorder
curl -L https://github.com/hung-eggie-do-covergo/rex-recorder/releases/latest/download/rex-recorder-macos-arm64.tar.gz | tar xz
```

## By hand

1. [Download rex-recorder](https://github.com/hung-eggie-do-covergo/rex-recorder/releases/latest/download/rex-recorder-macos-arm64.tar.gz)
   and double-click the file to unpack it.
2. In a terminal, go to the unpacked folder and run `./rex-recorder --help`. The first time, macOS says it can't check the file. Click **Done**.
3. Open **System Settings > Privacy & Security**, scroll down to the message about rex-recorder, and click **Open Anyway**.
4. Run `./rex-recorder --help` again and click **Open**. macOS won't ask after that.

## From the source

This needs Rust and Xcode's command line tools.

```sh
git clone https://github.com/hung-eggie-do-covergo/rex-recorder
cd rex-recorder
./package.sh
```

That makes the same package in `dist/`. Unpack it in the folder where you want to keep it.

## Set up Rex

On each device you want to speak into, turn on **Remote Control** in Rex's settings. That lets the Mac open a page there.
`rex client ls` on the Mac lists the devices that are connected.

## Set up your agent

In the rex-recorder folder, put the command on your path and add the skill, here for Claude Code:

```sh
mkdir -p ~/.local/bin ~/.claude/skills
ln -s "$PWD/rex-recorder" ~/.local/bin/
ln -s "$PWD/skill/rex-recorder" ~/.claude/skills/
```

`~/.local/bin` has to be in your `PATH`. An agent that is already running may need a new session to see the skill. For another
agent, link the skill into the folder it reads skills from. Only Claude Code has been tried.

## Check that it works

```sh
rex-recorder ask "Hello there."
```

The page opens on your device. Say the line and tap **Send**, or tap **Not now**.

## Update

In the rex-recorder folder, run the `curl` line again. A recorder that is running changes to the new one by itself, once nothing is being
recorded. The links keep working, and your takes stay.

## Uninstall

```sh
rm ~/.local/bin/rex-recorder ~/.claude/skills/rex-recorder
```

Then delete the rex-recorder folder. Your takes are in `~/Library/Application Support/rex-recorder`: delete that too if you don't want to keep them.
