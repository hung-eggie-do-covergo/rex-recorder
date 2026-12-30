//! Everything that goes through Rex's own command.
use serde::Serialize;
use serde_json::Value;
use std::{env, fs, io::Write, path::Path, time::Duration};
use tokio::process::Command;

pub const NOBODY: &str = "No device is connected to Rex";

pub async fn run(program: &str, args: &[&str], block: Option<&str>) -> Result<String, String> {
    let mut command = Command::new(program);
    command.args(args).kill_on_drop(true);
    // Rex only finds a terminal from within its own session, and this server may have been started in another.
    if let Some(block) = block { command.env("REX_BLOCK", block); }
    let out = tokio::time::timeout(Duration::from_secs(20), command.output()).await.map_err(|_| format!("{program} didn't answer"))?.map_err(|error| format!("{program}: {error}"))?;
    if !out.status.success() { return Err(String::from_utf8_lossy(&out.stderr).trim().to_string()) }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}
fn list(text: &str, name: &str) -> Vec<Value> {
    let value: Value = serde_json::from_str(text).unwrap_or_default();
    value.get(name).unwrap_or(&value).as_array().cloned().unwrap_or_default()
}

/// The Rex terminal that shows this agent. A Claude session in the background has the REX_BLOCK of whichever terminal
/// started its helper, often another agent's, so for those it is the terminal of the session that shows it.
pub async fn block_here() -> Option<String> {
    let block = env::var("REX_BLOCK").ok()?;
    let Ok(job) = env::var("CLAUDE_JOB_DIR") else { return Some(block) };
    let config = env::var("CLAUDE_CONFIG_DIR").unwrap_or_else(|_| format!("{}/.claude", env::var("HOME").unwrap_or_default()));
    let job = Path::new(&job).file_name()?.to_str()?;
    let shows = fs::read_dir(Path::new(&config).join("sessions")).ok()?.flatten()
        .filter_map(|file| serde_json::from_slice::<Value>(&fs::read(file.path()).ok()?).ok()).find(|session| session["parkedJobId"] == job)?;
    let started = run("ps", &["eww", "-o", "command=", "-p", &shows["pid"].to_string()], None).await.ok()?;
    let found = started.split_once(" REX_BLOCK=")?.1.split_whitespace().next()?;
    found.starts_with("block:").then(|| found.to_string())
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Device { pub id: String, pub name: String }

/// Newest connection first. An iPad or iPhone drops its connection when Rex leaves the screen, so the newest is the best
/// guess at the one in somebody's hand.
fn devices_in(text: &str) -> Vec<Device> {
    let mut found: Vec<Value> = list(text, "clients").into_iter().filter(|client| client["connection_state"] == "connected" && client["info"]["kind"] == "app").collect();
    // All of them are written in the time zone of this Mac, so they sort as text.
    found.sort_by_key(|client| std::cmp::Reverse(client["connected_at"].as_str().unwrap_or_default().to_string()));
    found.iter().filter_map(|client| Some(Device { id: client["client_id"].as_str()?.into(), name: client["info"]["label"].as_str()?.into() })).collect()
}
pub async fn devices() -> Result<Vec<Device>, String> {
    Ok(devices_in(&run("rex", &["client", "ls", "--json"], None).await.map_err(|error| if error.contains("os error 2") { "There is no `rex` command on this Mac. Install Rex from https://www.superlogical.com/rex" } else { "Rex is not running here" })?))
}

fn pick(devices: Vec<Device>, wanted: Option<&str>) -> Result<Device, String> {
    let plain = |text: &str| text.to_lowercase().replace('’', "'");
    if devices.is_empty() { return Err(NOBODY.into()) }
    match wanted {
        Some(name) => devices.iter().find(|device| device.id == name || device.name == name).or_else(|| devices.iter().find(|device| plain(&device.name).contains(&plain(name)))).cloned().ok_or(format!("{name} is not connected to Rex")),
        None => devices.into_iter().next().ok_or(NOBODY.into()),
    }
}

/// Text for the part of a link behind the #.
fn encoded(text: &str) -> String { text.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect() }

/// Opens a link on a device through Rex, and returns the device's name. "here" is this Mac's own browser. The page gets the name too, so
/// that what comes next opens on the same device. Rex makes a new id at every connection, so that wouldn't do.
pub async fn open_on(link: &str, wanted: Option<&str>) -> Result<String, String> {
    if wanted == Some("here") { return run("open", &[&format!("{link}#on=here")], None).await.map(|_| "this Mac".into()) }
    let device = pick(devices().await?, wanted)?;
    run("rex", &["-C", &device.id, "do", "client.url.open", &format!("url={link}#on={}", encoded(&device.name))], None).await
        .map_err(|_| format!("Rex couldn't open it on {}. Is Remote Control on there, and Rex on the screen?", device.name))?;
    Ok(device.name)
}

/// Closes what Rex opened to reach this port, as it would keep that after the server quits.
pub async fn close_forwards(port: u16) {
    let mine = [format!("localhost:{port}"), format!("127.0.0.1:{port}")];
    let Ok(text) = run("rex", &["forward", "ls", "-A", "--json"], None).await else { return };
    for forward in list(&text, "forwards") {
        let (Some(connect), Some(block)) = (forward["connect"].as_str(), forward["block_id"].as_str()) else { continue };
        if forward["direction"] == "local" && mine.iter().any(|own| own == connect) { let _ = run("rex", &["forward", "close", block], Some(block)).await; }
    }
}

/// Shows in Rex that the agent in this terminal waits for its user, and why. Without a message, that it no longer does.
pub async fn flag(block: &str, message: Option<&str>) {
    let report = match message {
        Some(text) => format!("state=blocked:id=rex-recorder:app=rex-recorder:title={}:msg={}", base64("Recorder"), base64(text)),
        None => "state=clear:id=rex-recorder".into(),
    };
    let Ok(text) = run("rex", &["block", "call", "-b", block, "process"], Some(block)).await else { return };
    let pid = serde_json::from_str::<Value>(&text).unwrap_or_default()["child"]["pid"].to_string();
    let Ok(tty) = run("ps", &["-o", "tty=", "-p", &pid], None).await else { return };
    if tty.trim().strip_prefix("ttys").is_some_and(|number| !number.is_empty() && number.bytes().all(|digit| digit.is_ascii_digit())) {
        if let Ok(mut terminal) = fs::OpenOptions::new().write(true).open(format!("/dev/{}", tty.trim())) { let _ = terminal.write_all(format!("\x1b]7501;{report}\x1b\\").as_bytes()); }
    }
}
fn base64(text: &str) -> String {
    const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    text.as_bytes().chunks(3).flat_map(|part| {
        let bits = part.iter().fold(0u32, |sum, byte| sum << 8 | *byte as u32) << (8 * (3 - part.len()));
        (0..4).map(move |i| if i <= part.len() { LETTERS[(bits >> (18 - 6 * i) & 63) as usize] as char } else { '=' })
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    const TWO: &str = r#"{"clients":[
        {"client_id":"client:1","info":{"kind":"app","label":"Sam’s MacBook Air"},"connected_at":"2026-12-29T21:37:39.6+07:00","connection_state":"connected"},
        {"client_id":"client:2","info":{"kind":"app","label":"iPad"},"connected_at":"2026-12-29T22:37:39.6+07:00","connection_state":"connected"},
        {"client_id":"client:3","info":{"kind":"app","label":"iPhone"},"connected_at":"2026-12-29T23:37:39.6+07:00","connection_state":"disconnected"},
        {"client_id":"client:4","info":{"kind":"cli","label":"cli"},"connected_at":"2026-12-29T23:37:39.6+07:00","connection_state":"connected"}]}"#;

    #[test] fn the_newest_connection_is_the_default() {
        assert_eq!(pick(devices_in(TWO), None).unwrap().name, "iPad");
        assert_eq!(pick(devices_in(TWO), Some("sam's mac")).unwrap().id, "client:1");
        assert!(pick(devices_in(TWO), Some("iPhone")).is_err()); assert!(pick(devices_in("[]"), None).is_err());
    }
    #[test] fn base64_matches_the_standard() { assert_eq!(["", "f", "fo", "foo", "foob", "é"].map(base64), ["", "Zg==", "Zm8=", "Zm9v", "Zm9vYg==", "w6k="]) }
}
