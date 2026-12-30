//! Compares what was said with the line. The listening is Swift, and runs in a process of its own: it can hang or crash without harm.
use serde_json::{Value, json};
use std::{env, ffi::CString, path::Path, time::Duration};
use tokio::process::Command;

unsafe extern "C" { fn hearing_main(words: *const std::ffi::c_char) -> !; }

/// The hidden command that does the work.
pub fn main(words: &[String]) -> ! {
    let words = CString::new(serde_json::to_string(words).unwrap()).unwrap();
    unsafe { hearing_main(words.as_ptr()) }
}

async fn ask(words: &[&str], limit: u64) -> Value {
    let Ok(program) = env::current_exe() else { return json!({ "problem": "The words are not checked" }) };
    let job = Command::new(program).arg("hearing").arg("--").args(words).kill_on_drop(true).output();
    match tokio::time::timeout(Duration::from_secs(limit), job).await {
        Err(_) => json!({ "problem": "Checking the words took too long" }),
        Ok(Err(error)) => json!({ "problem": format!("The words are not checked: {error}") }),
        Ok(Ok(out)) => serde_json::from_slice(&out.stdout).unwrap_or_else(|_| json!({ "problem": "Checking the words failed" })),
    }
}

/// { heard, missing, extra }, or { problem } when it can't tell.
pub async fn hear(file: &Path, line: &str, language: &str, seconds: f64) -> Value { ask(&["hear", &file.to_string_lossy(), line, language], 60 + seconds as u64).await }
/// The same for words that were heard before, when the line has changed.
pub async fn compare(heard: &str, line: &str, language: &str) -> Value {
    let mut out = ask(&["compare", line, heard, language], 60).await;
    if out["problem"].is_null() { out["heard"] = json!(heard) }
    out
}
/// { state }: "ready", "missing" when it has to be installed, or "unknown". A { problem } says why it isn't ready.
pub async fn language(name: &str) -> Value { ask(&["language", name], 60).await }
pub async fn install(name: &str) -> Value { ask(&["install", name], 1800).await }
