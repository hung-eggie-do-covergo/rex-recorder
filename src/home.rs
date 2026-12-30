//! Where everything is kept, and how the command finds the server.
use serde::{Serialize, de::DeserializeOwned};
use sha2::{Digest, Sha256};
use std::{env, fs, io, io::Write, os::unix::fs::{DirBuilderExt, OpenOptionsExt}, path::{Path, PathBuf}, time::{Duration, SystemTime}};

pub fn home() -> PathBuf {
    env::var_os("REX_RECORDER_HOME").map(PathBuf::from).unwrap_or_else(|| {
        PathBuf::from(env::var_os("HOME").expect("HOME is not set")).join("Library/Application Support/rex-recorder")
    })
}
pub fn port() -> u16 { env::var("REX_RECORDER_PORT").ok().and_then(|text| text.parse().ok()).unwrap_or(47393) }

pub fn now() -> u64 { SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default().as_millis() as u64 }
pub fn hash(data: &[u8]) -> String { hex(&Sha256::digest(data)) }
fn hex(bytes: &[u8]) -> String { bytes.iter().map(|byte| format!("{byte:02x}")).collect() }
pub fn random(bytes: usize) -> String { let mut out = vec![0; bytes]; getrandom::fill(&mut out).expect("no random numbers"); hex(&out) }

pub fn make_folder(path: &Path) -> io::Result<()> { fs::DirBuilder::new().recursive(true).mode(0o700).create(path) }

/// Writes a file so that it is either there whole and on the disk, or not at all.
pub fn write_whole(file: &Path, data: &[u8]) -> io::Result<()> {
    let part = PathBuf::from(format!("{}.{}.part", file.display(), random(4)));
    let written = (|| {
        let mut out = fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&part)?;
        out.write_all(data)?; out.sync_all()?;
        if fs::read(&part)? != data { return Err(io::Error::other("what was written reads back differently")) }
        fs::rename(&part, file)
    })();
    if written.is_err() { let _ = fs::remove_file(&part); }
    written
}
pub fn write_json(file: &Path, value: &impl Serialize) -> io::Result<()> { write_whole(file, &serde_json::to_vec(value)?) }
pub fn read_json<T: DeserializeOwned>(file: &Path) -> io::Result<T> { Ok(serde_json::from_slice(&fs::read(file)?)?) }

/// The word in every link. It stays the same, so a page that is still open can connect again after a restart.
pub fn secret() -> io::Result<String> {
    let file = home().join("secret");
    make_folder(&home())?;
    // Two agents may start at the same moment: link() lets only one of them make the file, and never a half one.
    if !file.exists() {
        let part = home().join(format!("secret.{}", random(4)));
        write_whole(&part, random(24).as_bytes())?;
        let _ = fs::hard_link(&part, &file); fs::remove_file(&part)?;
    }
    fs::read_to_string(file)
}
pub fn save_port(port: u16) -> io::Result<()> { write_json(&home().join("port"), &port) }
pub fn link_to(port: u16) -> io::Result<String> { Ok(format!("http://localhost:{port}/{}/", secret()?)) }

pub fn agent(limit: Option<Duration>) -> ureq::Agent { ureq::Agent::config_builder().timeout_global(limit).http_status_as_error(false).proxy(None).build().into() }

/// The link of the server that runs now, on the port it wrote down or on the one given.
pub fn running(on: Option<u16>) -> Option<String> {
    let link = link_to(on.or_else(|| read_json(&home().join("port")).ok())?).ok()?;
    let mut answer = agent(Some(Duration::from_secs(3))).get(format!("{link}ping")).call().ok()?;
    let value: serde_json::Value = answer.body_mut().read_json().ok()?;
    (value["app"] == "rex-recorder").then_some(link)
}
