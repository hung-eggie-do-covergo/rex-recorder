//! What waits for the user in all of the tools: rex-browser, rex-recorder and rex-dailies. Each keeps one small file for each of its own
//! requests in a shared folder, and reads those of the others. So they open one page after another, and never on top of him.
use crate::home::{make_folder, now, write_json};
use serde::{Deserialize, Serialize};
use std::{env, fs, io, path::PathBuf, time::SystemTime};

pub const APP: &str = "rex-recorder";
/// Busy without a request. Others respect its `active`, and never list it.
pub const IN_USE: &str = "in-use";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Waiting {
    pub app: String, pub id: String, pub title: String, pub from: String, pub since: u64,
    /// When he was last busy with it, and whether a page was opened for it already.
    pub active: u64, pub opened: bool,
}
impl Waiting {
    fn file(&self) -> String { format!("{}-{}.json", self.app, self.id) }
    fn place(&self) -> (u64, String) { (self.since, self.file()) }
}

/// The program that opens a request of that tool.
pub fn program(app: &str) -> Option<&'static str> {
    match app { "rex-browser" => Some("rex-browser-do"), "rex-recorder" => Some("rex-recorder"), "rex-dailies" => Some("rex-dailies"), _ => None }
}
pub fn good_id(id: &str) -> bool { !id.is_empty() && !id.starts_with('-') && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') }

fn folder() -> PathBuf {
    env::var_os("REX_WAITING_HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(env::var_os("HOME").expect("HOME is not set")).join("Library/Application Support/rex-waiting"))
}
/// Whether the owner still runs: it writes its files again every 20 seconds.
fn fresh(file: &fs::DirEntry) -> bool { file.metadata().and_then(|about| about.modified()).is_ok_and(|at| at.elapsed().is_ok_and(|age| age.as_secs() < 60) || at > SystemTime::now()) }
fn files() -> Vec<(fs::DirEntry, Waiting)> {
    fs::read_dir(folder()).into_iter().flatten().flatten().filter(|file| file.path().extension().is_some_and(|end| end == "json"))
        .filter_map(|file| { let one = serde_json::from_slice(&fs::read(file.path()).ok()?).ok()?; Some((file, one)) }).collect()
}

/// Every file that is right and whose owner still runs, oldest first.
pub fn read() -> Vec<Waiting> {
    let mut all: Vec<Waiting> = files().into_iter().filter(|(file, one)| fresh(file) && program(&one.app).is_some() && good_id(&one.id)).map(|(_, one)| one).collect();
    all.sort_by_key(Waiting::place);
    all
}

/// Removes what an earlier server of this tool left behind when it was killed.
pub fn clean() { for (file, one) in files() { if one.app == APP && !fresh(&file) { let _ = fs::remove_file(file.path()); } } }

/// Makes the files of this server what `next` says. `last` is what it wrote before, and when. They are written whole every time, as
/// another tool may have deleted one while the Mac slept.
pub fn write(last: &mut Vec<(Waiting, u64)>, next: Vec<Waiting>) -> io::Result<()> {
    if !next.is_empty() { make_folder(&folder())? }
    for (old, _) in last.iter().filter(|(old, _)| !next.iter().any(|one| one.id == old.id)) { let _ = fs::remove_file(folder().join(old.file())); }
    let mut kept = vec![];
    for one in next {
        let same = last.iter().find(|(old, at)| now() < at + 15_000 && one == Waiting { active: one.active, ..old.clone() });
        kept.push(if let Some(same) = same { same.clone() } else { write_json(&folder().join(one.file()), &one)?; (one, now()) });
    }
    *last = kept;
    Ok(())
}

/// Whether this request may open a page by itself: he isn't busy with anything else, and nothing older still has to open.
pub fn my_turn(all: &[Waiting], me: &Waiting) -> bool {
    all.iter().filter(|one| one.file() != me.file() && !(one.app == APP && one.id == IN_USE)).all(|one| {
        // One that couldn't open is `opened` too, and comes after all that didn't have their turn.
        let before = one.id != IN_USE && !one.opened && (me.opened || one.place() < me.place());
        !before && one.active + 60_000 <= now()
    })
}

/// What waits in the other tools, for the page.
pub fn others(all: Vec<Waiting>) -> Vec<Waiting> { all.into_iter().filter(|one| one.app != APP && one.id != IN_USE).collect() }

#[cfg(test)]
mod tests {
    use super::*;
    fn one(app: &str, id: &str, since: u64, active: u64, opened: bool) -> Waiting { Waiting { app: app.into(), id: id.into(), title: "".into(), from: "".into(), since, active, opened } }

    #[test] fn the_oldest_goes_first_and_never_on_top_of_him() {
        let me = one(APP, "b", 2, 0, false);
        let turn = |other: Waiting| my_turn(&[me.clone(), other], &me);
        assert!(my_turn(&[], &me));
        assert!(!turn(one("rex-dailies", "a", 1, 0, false))); assert!(turn(one("rex-dailies", "a", 1, 0, true))); assert!(turn(one("rex-dailies", "c", 3, 0, false)));
        assert!(!turn(one("rex-dailies", "c", 3, now(), true))); assert!(!turn(one("rex-browser", IN_USE, 0, now(), true)));
        assert!(turn(one("rex-browser", IN_USE, 0, 0, false))); assert!(turn(one(APP, IN_USE, 0, now(), true)));
        // At the same time, the lower file name is first.
        assert!(!turn(one("rex-browser", "z", 2, 0, false))); assert!(!turn(one("rex-dailies", "z", 2, 0, false))); assert!(turn(one(APP, "c", 2, 0, false)));
        // One that couldn't open waits for all the others.
        assert!(!my_turn(&[one("rex-dailies", "c", 3, 0, false)], &one(APP, "b", 2, 0, true)));
    }
    #[test] fn ids_are_only_names() { assert!(good_id("02f5-a_B")); for bad in ["", "../x", "a b", "-x", "a.json", "é"] { assert!(!good_id(bad)) } }
}
