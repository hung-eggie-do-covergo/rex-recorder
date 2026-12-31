mod hearing;
mod home;
mod queue;
mod rex;
mod server;
mod sound;

use clap::{Parser, Subcommand};
use home::{home, make_folder, running, write_whole};
use serde_json::{Value, json};
use std::{collections::HashSet, env, fs, os::unix::process::CommandExt, path::{Path, PathBuf, absolute}, process::{Command, Stdio, exit}, thread::sleep, time::{Duration, Instant}};

/// Somebody says a line on their iPad or Mac, and you get the take.
///
/// The page opens on their device. The command returns once they tap Send, which can take long, so run it in the background.
/// It prints JSON on stdout and everything else on stderr.
#[derive(Parser)]
#[command(version, after_help = "Exit codes: 0 they sent it, 3 they tapped Not now, 1 something went wrong, 2 wrong use.")]
struct Cli { #[command(subcommand)] command: Cmd }

#[derive(Subcommand)]
enum Cmd {
    /// Ask for one or more lines
    #[command(after_help = "Examples:\n  rex-recorder ask \"Ehh, no.\" --out take.wav\n  rex-recorder ask \"First line.\" \"Second line.\" --out takes/")]
    Ask {
        /// What to say, one argument for each line
        lines: Vec<String>,
        /// One line per row. Empty rows and # rows are skipped. "intro | Hello there." is saved as intro.wav
        #[arg(long, value_name = "FILE", conflicts_with = "lines")] file: Option<PathBuf>,
        /// A .wav file for one line, else a folder. Never overwrites. Without it, takes stay in rex-recorder's own folder
        #[arg(long, value_name = "PATH")] out: Option<PathBuf>,
        /// The language of the lines, such as vi-VN or de-DE
        #[arg(long, default_value = "en-US")] lang: String,
        /// Part of a device's name in Rex, or "here" for this Mac's browser. Default: the one that connected last
        #[arg(long, value_name = "DEVICE")] on: Option<String>,
        /// Open nothing, only print the link
        #[arg(long)] no_open: bool,
        /// Open at once, even while they are busy with something else. Only for when they asked for it themselves
        #[arg(long, conflicts_with = "no_open")] now: bool,
        /// For rex-dailies: it shows the page in a frame of its own, so nothing opens and nothing else lists it
        #[arg(long, hide = true)] inside: bool,
    },
    /// For rex-browser: keeps their voice line by line while they present, in a strip inside its page
    ///
    /// Opens nothing. The first line on stdout is {"id":"..."}, for the address of the strip: ?r=ID&tab&live. Ends when the page says so.
    Live {
        /// A folder for the takes. Never overwrites. Without it, they stay in rex-recorder's own folder
        #[arg(long, value_name = "DIR")] out: Option<PathBuf>,
        /// The language they speak, such as vi-VN or de-DE
        #[arg(long, default_value = "en-US")] lang: String,
    },
    /// Wait again after ask or live was cut off
    Wait {
        /// The request that ask printed. Without it, the one from this folder
        request: Option<String>,
    },
    /// Install a language on this Mac, to compare what was said with the line
    Language { language: String },
    /// For rex-browser and rex-dailies: opens a request, because they tapped it there
    #[command(hide = true)]
    ShowWaiting { request: String, #[arg(long)] on: Option<String> },
    /// For rex-dailies: prints the address of the server, and starts it when it doesn't run
    #[command(hide = true)]
    Link,
    #[command(hide = true)]
    Serve,
    #[command(hide = true)]
    Hearing { #[arg(last = true)] words: Vec<String> },
}

fn quit(code: i32, text: impl std::fmt::Display) -> ! { eprintln!("{text}"); exit(code) }

enum Failed { Answered(String), Lost(String) }
impl std::fmt::Display for Failed { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { let (Self::Answered(text) | Self::Lost(text)) = self; f.write_str(text) } }

/// Asks the server. Without a time limit: the answer comes when somebody has said their lines.
fn call(link: &str, path: &str, data: Option<Value>) -> Result<Value, Failed> {
    let lost = |error: ureq::Error| Failed::Lost(error.to_string());
    let (agent, url) = (home::agent(None), format!("{link}{path}"));
    let mut answer = match data { Some(data) => agent.post(url).send_json(data), None => agent.get(url).call() }.map_err(lost)?;
    let value: Value = answer.body_mut().with_config().limit(1 << 28).read_json().map_err(lost)?;
    if answer.status().is_success() { Ok(value) } else { Err(Failed::Answered(value["error"].as_str().unwrap_or("The recorder refused").into())) }
}

/// The link of the server, which is started when it doesn't run yet.
fn connect() -> Result<String, String> {
    if let Some(link) = running(None) { return Ok(link) }
    make_folder(&home()).map_err(|error| format!("{}: {error}", home().display()))?;
    let log = home().join("server.log");
    let out = fs::OpenOptions::new().create(true).append(true).open(&log).map_err(|error| format!("{}: {error}", log.display()))?;
    let error = out.try_clone().map_err(|error| error.to_string())?;
    // A process group of its own, so that it goes on when the agent is stopped.
    Command::new(env::current_exe().map_err(|error| error.to_string())?).arg("serve").current_dir(home()).process_group(0)
        .stdin(Stdio::null()).stdout(out).stderr(error).spawn().map_err(|error| error.to_string())?;
    let began = Instant::now();
    while began.elapsed() < Duration::from_secs(15) {
        if let Some(link) = running(None) { return Ok(link) }
        sleep(Duration::from_millis(100));
    }
    Err(format!("The recorder didn't start. See {}", log.display()))
}

/// The name and the text of each line.
fn lines_of(words: &[String], file: Option<&str>) -> Result<Vec<(String, String)>, String> {
    let rows: Vec<&str> = match file {
        Some(text) => text.lines().map(str::trim).filter(|row| !row.is_empty() && !row.starts_with('#')).collect(),
        None => words.iter().map(|word| word.trim()).filter(|word| !word.is_empty()).collect(),
    };
    if rows.is_empty() { return Err("There is no line to say. Try: rex-recorder ask \"Ehh, no.\" --out take.wav".into()) }
    let (digits, mut names) = (rows.len().to_string().len().max(2), HashSet::new());
    rows.iter().enumerate().map(|(i, row)| {
        let named = file.and(row.split_once('|')).map(|(name, text)| (name.trim(), text.trim()))
            .filter(|(name, text)| !name.is_empty() && !text.is_empty() && !name.starts_with('.') && name.chars().all(|c| c.is_alphanumeric() || "_.-".contains(c)));
        let (name, text) = named.map_or_else(|| (format!("{:0digits$}", i + 1), row.to_string()), |(name, text)| (name.into(), text.into()));
        if names.insert(name.to_lowercase()) { Ok((name, text)) } else { Err(format!("Two lines are named {name}")) }
    }).collect()
}

fn is_wav(path: &Path) -> bool { path.extension().is_some_and(|end| end.eq_ignore_ascii_case("wav")) }
fn target(out: &Path, name: &str, count: usize) -> PathBuf { if count == 1 && is_wav(out) { out.into() } else { out.join(format!("{name}.wav")) } }

/// Finds out whether the takes can go there, before anybody is asked to say anything.
fn check_out(out: &Path, names: &[&str]) -> Result<(), String> {
    if names.len() > 1 && is_wav(out) { return Err("For more than one line, --out is a folder".into()) }
    if let Some(taken) = names.iter().map(|name| target(out, name, names.len())).find(|file| file.exists()) { return Err(format!("{} exists already. Choose another --out", taken.display())) }
    let first = target(out, names[0], names.len());
    let place = first.parent().unwrap_or(out);
    let test = place.join(format!(".rex-recorder-{}", home::random(4)));
    fs::create_dir_all(place).and_then(|()| fs::write(&test, "")).and_then(|()| fs::remove_file(&test)).map_err(|error| format!("I can't write in {}: {error}", place.display()))
}

fn copy(from: &Path, to: &Path) -> Result<(), String> {
    let text = |error: std::io::Error| format!("{}: {error}", to.display());
    let take = fs::read(from).map_err(text)?;
    if to.exists() { return if fs::read(to).map_err(text)? == take { Ok(()) } else { Err(format!("{} exists already", to.display())) } }
    fs::create_dir_all(to.parent().unwrap_or(to)).and_then(|()| write_whole(to, &take)).map_err(text)
}

/// Copies the takes to where the agent wants them. Returns whether all of them are there.
fn deliver(result: &mut Value) -> bool {
    let out = result.as_object_mut().and_then(|fields| fields.remove("out")).and_then(|out| out.as_str().map(PathBuf::from));
    let (Some(out), Some(lines)) = (out, result["lines"].as_array_mut()) else { return true };
    let (count, mut all) = (lines.len(), true);
    for line in lines {
        let Some(from) = line["file"].as_str().map(PathBuf::from) else { continue };
        let to = target(&out, line["name"].as_str().unwrap_or_default(), count);
        match copy(&from, &to) {
            Ok(()) => line["file"] = json!(to),
            Err(error) => { eprintln!("{error}. The take is in {}", from.display()); line["not_copied"] = json!(error); all = false }
        }
    }
    all
}

/// One row for each line: short to read, and still easy to search.
fn print(mut result: Value) {
    let rows: Vec<String> = result["lines"].take().as_array().into_iter().flatten().map(Value::to_string).collect();
    println!("{{\"status\":{},{}\"lines\":[\n{}\n]}}", result["status"], result["takes_folder"].as_str().map(|folder| format!("\"takes_folder\":{},", json!(folder))).unwrap_or_default(), rows.join(",\n"));
}

fn wait(id: &str, block: Option<&str>, now: bool) -> ! {
    let request = id.to_string();
    std::thread::spawn(move || show(request, now));
    let mut failed = 0;
    loop {
        let link = connect().unwrap_or_else(|error| quit(1, error));
        let began = Instant::now();
        match call(&link, &format!("wait?request={id}{}", block.map(|block| format!("&block={block}")).unwrap_or_default()), None) {
            Ok(mut result) => {
                let all = deliver(&mut result);
                let code = if result["status"] == "declined" { 3 } else if all { 0 } else { 1 };
                print(result);
                let _ = call(&link, "delivered", Some(json!({ "request": id })));
                exit(code)
            }
            Err(Failed::Answered(error)) => quit(1, error),
            // The server stopped. It has everything on disk, so it can be started again.
            Err(Failed::Lost(error)) => { failed = if began.elapsed() > Duration::from_secs(60) { 1 } else { failed + 1 }; if failed > 5 { quit(1, error) } }
        }
    }
}

/// Keeps trying until it is open on a device, as nobody may have Rex open yet, or they are busy. The server knows when there is nothing to do.
fn show(id: String, mut now: bool) {
    let mut told = false;
    loop {
        // The server may have been started again since, on another port.
        match running(None).ok_or(Failed::Lost("The recorder is not running".into())).and_then(|link| call(&link, "show", Some(json!({ "request": id, "now": now })))) {
            Ok(value) => {
                if let Some(shown) = value["shown"].as_str() { eprintln!("Shown on {shown}.") }
                // The tool that shows it in a frame asks again after a restart, so without it nobody reads the answer. macOS gives an orphan to process 1.
                if value["inside"] == true { while std::os::unix::process::parent_id() != 1 { sleep(Duration::from_secs(1)) } exit(1) }
                return
            }
            Err(Failed::Lost(_)) => {}
            Err(error) => if !told { eprintln!("{error}. I keep trying."); told = true },
        }
        now = false;
        sleep(Duration::from_secs(5));
    }
}

fn main() {
    let cli = Cli::parse();
    if let Cmd::Hearing { words } = &cli.command { hearing::main(words) }
    let runtime = tokio::runtime::Runtime::new().unwrap_or_else(|error| quit(1, error));
    match cli.command {
        Cmd::Ask { lines, file, out, lang, on, no_open, now, inside } => {
            let text = file.map(|file| fs::read_to_string(&file).unwrap_or_else(|error| quit(2, format!("{}: {error}", file.display()))));
            let mut lines = lines_of(&lines, text.as_deref()).unwrap_or_else(|error| quit(2, error));
            let out = out.map(|out| absolute(&out).unwrap_or(out));
            // One line that goes to hello.wav is called hello.
            if let (Some(out), [(name, _)]) = (out.as_deref().filter(|out| is_wav(out)), &mut lines[..]) { if let Some(stem) = out.file_stem() { *name = stem.to_string_lossy().trim_start_matches('.').into() } }
            if let Some(out) = &out { check_out(out, &lines.iter().map(|(name, _)| name.as_str()).collect::<Vec<_>>()).unwrap_or_else(|error| quit(2, error)) }
            let (known, block) = runtime.block_on(async { (hearing::language(&lang).await, rex::block_here().await) });
            if let Some(problem) = known["problem"].as_str() { eprintln!("{problem}") }
            let (link, cwd) = (connect().unwrap_or_else(|error| quit(1, error)), env::current_dir().unwrap_or_default());
            let asked = call(&link, "ask", Some(json!({
                "lines": lines.iter().map(|(name, text)| json!({ "name": name, "text": text })).collect::<Vec<_>>(), "language": lang, "out": out, "cwd": cwd, "on": on, "no_open": no_open, "inside": inside,
                "from": cwd.file_name().unwrap_or_default().to_string_lossy(),
            }))).unwrap_or_else(|error| quit(1, error));
            let id = asked["id"].as_str().unwrap_or_default().to_string();
            eprintln!("Request {id}. If this is cut off: rex-recorder wait {id}\n{}", asked["link"].as_str().unwrap_or_default());
            wait(&id, block.as_deref(), now)
        }
        Cmd::Live { out, lang } => {
            let out = out.map(|out| absolute(&out).unwrap_or(out));
            // Nobody knows yet how many lines there will be. A second name makes it a folder.
            if let Some(out) = &out { check_out(out, &["01", "02"]).unwrap_or_else(|error| quit(2, error)) }
            if let Some(problem) = runtime.block_on(hearing::language(&lang))["problem"].as_str() { eprintln!("{problem}") }
            let (link, cwd) = (connect().unwrap_or_else(|error| quit(1, error)), env::current_dir().unwrap_or_default());
            let asked = call(&link, "ask", Some(json!({
                "lines": [], "language": lang, "out": out, "cwd": cwd, "no_open": true, "inside": true, "live": true, "from": cwd.file_name().unwrap_or_default().to_string_lossy(),
            }))).unwrap_or_else(|error| quit(1, error));
            let id = asked["id"].as_str().unwrap_or_default().to_string();
            println!("{}", json!({ "id": id })); eprintln!("If this is cut off: rex-recorder wait {id}");
            wait(&id, None, false)
        }
        Cmd::Wait { request } => {
            let id = request.unwrap_or_else(|| {
                let all = connect().map_err(Failed::Lost).and_then(|link| call(&link, "requests", None)).unwrap_or_else(|error| quit(1, error));
                let cwd = json!(env::current_dir().unwrap_or_default());
                let mine: Vec<_> = all.as_array().into_iter().flatten().filter(|request| request["cwd"] == cwd && request["delivered"] == false).collect();
                match mine[..] {
                    [one] => one["id"].as_str().unwrap_or_default().into(),
                    [] => match all.as_array().into_iter().flatten().filter(|request| request["cwd"] == cwd).max_by_key(|request| request["created"].as_u64()) {
                        Some(last) => { let id = last["id"].as_str().unwrap_or_default(); quit(2, format!("Nothing from this folder is left to wait for. For the last answer again: rex-recorder wait {id}")) }
                        None => quit(2, "Nobody was asked for anything from this folder"),
                    },
                    _ => quit(2, format!("Which one? {}", mine.iter().map(|r| format!("{} ({})", r["id"].as_str().unwrap_or_default(), r["status"].as_str().unwrap_or_default())).collect::<Vec<_>>().join(", "))),
                }
            });
            eprintln!("Waiting for {id}");
            wait(&id, runtime.block_on(rex::block_here()).as_deref(), false)
        }
        Cmd::ShowWaiting { request, on } => match connect().map_err(Failed::Lost).and_then(|link| call(&link, "show", Some(json!({ "request": request, "on": on, "now": true })))) {
            Ok(value) => println!("Shown on {}", value["shown"].as_str().unwrap_or_default()),
            Err(error) => quit(1, error),
        },
        Cmd::Language { language } => {
            let result = runtime.block_on(hearing::install(&language));
            println!("{result}");
            exit(if result["state"] == "ready" { 0 } else { 1 })
        }
        Cmd::Link => println!("{}", connect().unwrap_or_else(|error| quit(1, error))),
        Cmd::Serve => if let Err(error) = runtime.block_on(server::main()) { quit(1, error) },
        Cmd::Hearing { .. } => unreachable!(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn pairs(list: &[(&str, &str)]) -> Vec<(String, String)> { list.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect() }

    #[test] fn lines_from_words_and_from_a_file() {
        assert_eq!(lines_of(&["Ehh, no.".into(), " ".into(), "a | b".into()], None).unwrap(), pairs(&[("01", "Ehh, no."), ("02", "a | b")]));
        let file = "# a note\nintro | Hello there.\n\nJust a line.\r\nThis is it | really\nxin-chào | Chào bạn\n";
        assert_eq!(lines_of(&[], Some(file)).unwrap(), pairs(&[("intro", "Hello there."), ("02", "Just a line."), ("03", "This is it | really"), ("xin-chào", "Chào bạn")]));
        assert!(lines_of(&[], Some("a | x\nA | y")).is_err()); assert!(lines_of(&[], Some("# only\n")).is_err());
        assert_eq!(lines_of(&[], Some("../x | y")).unwrap()[0].0, "01");
    }
    #[test] fn takes_never_replace_a_file() {
        let folder = env::temp_dir().join(format!("rex-recorder-{}", home::random(4)));
        fs::create_dir(&folder).unwrap();
        let (from, to) = (folder.join("from.wav"), folder.join("new/to.wav"));
        fs::write(&from, "take").unwrap();
        assert!(check_out(&to, &["01"]).is_ok()); copy(&from, &to).unwrap(); copy(&from, &to).unwrap();
        assert!(check_out(&to, &["01"]).is_err()); assert!(check_out(&to, &["01", "02"]).is_err());
        fs::write(&to, "another").unwrap();
        assert!(copy(&from, &to).is_err()); assert_eq!(fs::read_to_string(&to).unwrap(), "another");
        fs::remove_dir_all(folder).unwrap();
    }
}
