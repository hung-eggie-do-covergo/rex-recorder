//! Shows the page, keeps the takes, and lets agents wait. One for each Mac: a browser keeps takes by address, so the page needs one address.
use crate::{hearing, home::*, queue::{self, Waiting}, rex, sound::{self, Mic, Level, Problem, Sound}};
use axum::{Json, Router, body::Bytes, extract::{DefaultBodyLimit, Path as At, Query, Request, State}, http::{HeaderMap, StatusCode, header}, middleware::{self, Next}, response::{Html, IntoResponse, Response, Sse, sse::{Event, KeepAlive}}, routing::{get, post, put}};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::{BTreeMap, HashMap, HashSet}, convert::Infallible, fs, os::unix::fs::{FileExt, MetadataExt}, path::PathBuf, sync::{Arc, Mutex, MutexGuard}, time::Duration};
use tokio::{net::TcpListener, sync::{mpsc, watch}};
use tokio_stream::{Stream, StreamExt, wrappers::WatchStream};

const MINUTE: u64 = 60_000;
const IDLE: u64 = 10 * MINUTE;

#[derive(Clone, Serialize, Deserialize)]
struct Take {
    id: String, file: String, recorded: u64, sound: Sound, mic: Mic, problems: Vec<Problem>, hearing: Option<Value>,
    /// The words of the line when it was recorded, and whether they said that it is fine as it is.
    #[serde(default)] said: String, #[serde(default)] accepted: bool,
    /// Where the words start and end, in seconds.
    #[serde(default)] speech: Option<(f64, f64)>,
    /// The same take made as loud as a draft, in a file of its own. `file` stays as it was recorded.
    #[serde(default)] level: Option<Level>,
}
#[derive(Clone, Serialize, Deserialize)]
struct Line { name: String, text: String, /** What the agent wrote, once they changed it. */ #[serde(default)] asked: Option<String>, chosen: Option<String>, #[serde(default)] takes: Vec<Take> }
#[derive(Clone, Serialize, Deserialize)]
struct Asked {
    id: String, from: String, cwd: String, out: Option<String>, language: String, created: u64, status: String, #[serde(default)] delivered: bool,
    /// Whether a page was opened for it, or it has to stay closed. Part of a device's name, if the agent wants a certain one.
    #[serde(default = "yes")] opened: bool, #[serde(default)] on: Option<String>,
    /// It belongs to a page of rex-dailies, which shows it in a frame. Nobody else gets to see it.
    #[serde(default)] inside: bool,
    /// It has no lines at first: each take brings the words that were on the screen of a presentation.
    #[serde(default)] live: bool,
    lines: Vec<Line>,
}
fn yes() -> bool { true }

impl Asked {
    fn title(&self) -> String { if self.lines.len() == 1 { "Record a line".into() } else { format!("Record {} lines", self.lines.len()) } }
}
impl Take {
    /// The file to play, to check and to give to the agent.
    fn plays(&self) -> String { if self.level.is_some() { self.file.replace(".wav", "-level.wav") } else { self.file.clone() } }
    /// Writes the louder file. Without a voice in it, there is nothing to go by, and the take stays as it is.
    fn keep_level(&mut self, folder: &std::path::Path, louder: Option<(Vec<u8>, Level, Vec<u8>)>) -> std::io::Result<()> {
        let Some((louder, level, bars)) = louder else { return Ok(()) };
        self.level = Some(level); self.mic.bars = bars;
        write_whole(&folder.join(self.plays()), &louder)
    }
}
impl Line { fn used(&self) -> Option<&Take> { self.takes.iter().find(|take| Some(&take.id) == self.chosen.as_ref()) } }

#[derive(Default)]
struct Data {
    requests: BTreeMap<String, Asked>,
    /// How many agents wait for each request now, and how many pages are open.
    waiters: HashMap<String, usize>, pages: usize,
    /// When somebody last did something on a page, until when a page may be recording, and when the last page or agent left.
    used: u64, recording: u64, quiet: u64,
    /// Requests that couldn't open, so that they don't hold up the rest.
    skipped: HashSet<String>,
}

/// Request, line, take, and what was heard in it before, if only the line has changed.
type ToHear = (String, usize, String, Option<String>);
impl Data {
    fn waiting(&self, request: &Asked, active: u64) -> Waiting {
        Waiting { app: queue::APP.into(), id: request.id.clone(), title: request.title(), from: request.from.clone(), since: request.created, active, opened: request.opened || self.skipped.contains(&request.id) }
    }
}

struct App { link: String, secret: String, data: Mutex<Data>, changed: watch::Sender<()>, queue: Mutex<Vec<(Waiting, u64)>>, others: watch::Sender<Vec<Waiting>>, listen: mpsc::UnboundedSender<ToHear> }
type Shared = State<Arc<App>>;

struct Fail(StatusCode, String);
impl IntoResponse for Fail { fn into_response(self) -> Response { (self.0, Json(json!({ "error": self.1 }))).into_response() } }
type Answer = Result<Json<Value>, Fail>;
fn fail(code: StatusCode, text: impl Into<String>) -> Fail { Fail(code, text.into()) }
fn broken(error: impl std::fmt::Display) -> Fail { eprintln!("{} {error}", now()); fail(StatusCode::INTERNAL_SERVER_ERROR, format!("The Mac couldn't save it: {error}")) }
fn missing(what: &str) -> Fail { fail(StatusCode::NOT_FOUND, format!("This Mac doesn't know that {what}")) }

fn words(speech: Option<(f64, f64)>) -> Value { json!(speech.map(|(from, to)| json!({ "from": from, "to": to }))) }
fn folder(id: &str) -> PathBuf { home().join("requests").join(id) }
fn save(request: &Asked) -> Result<(), Fail> { write_json(&folder(&request.id).join("request.json"), request).map_err(broken) }

impl App {
    fn data(&self) -> MutexGuard<'_, Data> { self.data.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) }
    fn tell(&self) { self.changed.send_replace(()); }
    /// Changes an open request and saves it. When saving fails, nothing changed.
    fn change(&self, id: &str, job: impl FnOnce(&mut Asked) -> Result<(), Fail>) -> Answer {
        let mut data = self.data();
        data.used = now();
        let request = data.requests.get_mut(id).ok_or_else(|| missing("request"))?;
        if request.status != "open" { return Err(fail(StatusCode::CONFLICT, "That request is finished")) }
        let mut next = request.clone();
        job(&mut next)?; save(&next)?; *request = next;
        drop(data); self.tell();
        Ok(Json(json!({})))
    }
    /// Brings the shared queue up to date, and returns all of it.
    fn queue(&self) -> Vec<Waiting> {
        let mut last = self.queue.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let next = {
            let (data, now) = (self.data(), now());
            let open = || data.requests.values().filter(|request| request.status == "open");
            // While a request is on the screen, they may be practising the line.
            let active = if now < data.recording || data.pages > 0 && now < data.used + 5 * MINUTE && open().any(|request| !request.inside) { now } else { data.used };
            let mut next: Vec<Waiting> = open().filter(|request| !request.inside && data.waiters.contains_key(&request.id)).map(|request| data.waiting(request, active)).collect();
            if next.is_empty() && now < active + MINUTE { next.push(Waiting { app: queue::APP.into(), id: queue::IN_USE.into(), title: "".into(), from: "".into(), since: now, active, opened: true }) }
            next
        };
        if let Err(error) = queue::write(&mut last, next) { eprintln!("The shared queue: {error}") }
        queue::read()
    }
    /// What a page shows: every open request, oldest first, or in a frame only its own.
    fn shown(&self, only: Option<&str>) -> String {
        let data = self.data();
        let mut open: Vec<&Asked> = data.requests.values().filter(|request| request.status == "open" && only.map_or(!request.inside, |id| request.id == id)).collect();
        open.sort_by_key(|request| request.created);
        json!(open.iter().map(|request| json!({
            "id": request.id, "from": request.from, "language": request.language, "waiting": data.waiters.contains_key(&request.id),
            "lines": request.lines.iter().map(|line| json!({
                "name": line.name, "text": line.text, "chosen": line.chosen,
                "takes": line.takes.iter().map(|take| json!({
                    "id": take.id, "recorded": take.recorded, "seconds": take.sound.seconds, "bars": if Some(&take.id) == line.chosen.as_ref() { &take.mic.bars[..] } else { &[] }, "problems": take.problems, "hearing": take.hearing,
                    "accepted": take.accepted, "speech": words(take.speech), "changed": !take.said.is_empty() && take.said != line.text,
                })).collect::<Vec<_>>(),
            })).collect::<Vec<_>>(),
        })).collect::<Vec<_>>()).to_string()
    }
    /// What the agent gets, once the request is finished and the words of each take were checked. Agents pay for every word of it, so
    /// it has only what they can act on. A take always has `as_written` or `not_checked`, so "not checked" never looks like "fine".
    fn answer(&self, id: &str) -> Result<Option<Value>, Fail> {
        let data = self.data();
        let request = data.requests.get(id).ok_or_else(|| missing("request"))?;
        if request.status == "open" || request.lines.iter().filter_map(Line::used).any(|take| take.hearing.is_none()) { return Ok(None) }
        let others = |line: &Line| -> Vec<String> { line.takes.iter().filter(|take| Some(&take.id) != line.chosen.as_ref()).map(Take::plays).collect() };
        let mut out = json!({ "status": request.status, "out": request.out });
        if request.lines.iter().any(|line| !others(line).is_empty()) { out["takes_folder"] = json!(folder(id)) }
        out["lines"] = request.lines.iter().map(|line| {
            let mut row = json!({ "name": line.name, "file": line.used().map(|take| folder(id).join(take.plays())) });
            if request.live { row["line"] = json!(line.text) }
            if let Some(asked) = &line.asked { row["asked"] = json!(asked); row["line"] = json!(line.text) }
            if let Some(take) = line.used() {
                row["seconds"] = json!(take.sound.seconds); row["lufs"] = json!(take.level.as_ref().map_or(take.sound.lufs, |level| level.lufs));
                if let Some(level) = &take.level { row["original"] = json!(folder(id).join(&take.file)); row["gain_db"] = json!(level.gain_db) }
                // Takes from before 2026-12-30 don't have it yet.
                let speech = take.speech.or_else(|| sound::voice(&fs::read(folder(id).join(&take.file)).ok()?).map(|voice| (voice.from, voice.to)));
                if speech.is_some() { row["speech"] = words(speech) }
                let hearing = take.hearing.clone().unwrap_or_default();
                match hearing["heard"].as_str() {
                    Some(heard) => {
                        let same = hearing["missing"] == json!([]) && hearing["extra"] == json!([]);
                        row["as_written"] = json!(same);
                        if !same { row["line"] = json!(line.text); row["heard"] = json!(heard) }
                    }
                    None => { row["not_checked"] = json!(hearing["problem"].as_str().unwrap_or("The words are not checked")); row["line"] = json!(line.text) }
                }
                if take.accepted { row["accepted"] = json!(true) }
                if !take.problems.is_empty() { row["problems"] = take.problems.iter().map(|problem| problem.message.clone()).collect(); row["microphone"] = json!(take.mic.label) }
            }
            if !others(line).is_empty() { row["other_takes"] = json!(others(line)) }
            row
        }).collect();
        Ok(Some(out))
    }
}

// Pages

/// Counts a page or an agent for as long as its connection lasts.
struct Here { app: Arc<App>, page: bool, waits: Option<(String, Option<String>)> }
impl Drop for Here {
    fn drop(&mut self) {
        let mut data = self.app.data();
        data.quiet = now();
        match self.waits.take() {
            None => if self.page { data.pages -= 1 },
            Some((id, block)) => {
                let left = data.waiters.get_mut(&id).map(|count| { *count -= 1; *count });
                if left == Some(0) { data.waiters.remove(&id); }
                if let Some(block) = block { tokio::spawn(async move { rex::flag(&block, None).await }); }
            }
        }
        drop(data); self.app.tell();
    }
}

async fn page(State(app): Shared) -> Html<&'static str> { app.data().used = now(); Html(include_str!("page.html")) }

#[derive(Deserialize)]
struct Only { request: Option<String> }

async fn events(State(app): Shared, Query(only): Query<Only>) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    // A frame can't show other requests, so it doesn't count as an open page.
    let page = only.request.is_none();
    if page { app.data().pages += 1 }
    let here = Here { app: app.clone(), page, waits: None };
    let news = WatchStream::new(app.changed.subscribe()).map(move |()| Ok(Event::default().data(here.app.shown(only.request.as_deref()))));
    let others = WatchStream::new(app.others.subscribe()).map(|others| Ok(Event::default().event("others").data(json!(others).to_string())));
    // A dropped connection is only noticed when something is sent.
    Sse::new(news.merge(others)).keep_alive(KeepAlive::new().interval(Duration::from_secs(10)))
}

// Takes

#[derive(Deserialize)]
struct Sent {
    request: String, #[serde(default)] line: usize, id: String, at: Option<u64>,
    /// Only while presenting: the words of the line, and where in the take it began and the next one came, in seconds.
    text: Option<String>, began: Option<f64>, ended: Option<f64>,
}

/// Saves a take, and answers only once it is on the disk, whole. The page deletes its own copy after that answer.
async fn keep(State(app): Shared, Query(sent): Query<Sent>, headers: HeaderMap, body: Bytes) -> Answer {
    let header = |name: &str| headers.get(name).and_then(|value| value.to_str().ok()).unwrap_or_default().to_string();
    let (sum, mic) = (header("x-sha256"), header("x-mic"));
    if sent.id.is_empty() || sent.id.len() > 64 || !sent.id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') { return Err(fail(StatusCode::BAD_REQUEST, "Bad take")) }
    tokio::task::spawn_blocking(move || {
        if hash(&body) != sum { return Err(fail(StatusCode::UNPROCESSABLE_ENTITY, "The take didn't arrive whole")) }
        let sound = sound::measure(&body).map_err(|error| fail(StatusCode::UNPROCESSABLE_ENTITY, error))?;
        let mic: Mic = serde_json::from_str(&mic).unwrap_or_default();
        let voice = sound::voice_between(&body, sent.began, sent.ended);
        let problems = sound::problems(&sound, &mic, voice.as_ref().map(|voice| voice.over));
        // Before the lock, as it takes a while for a long take.
        let louder = voice.as_ref().and_then(|voice| sound::level(&body, voice.from, voice.to));
        let mut data = app.data();
        data.used = now();
        // While they present, the microphone stays open after a take.
        if !data.requests.get(&sent.request).is_some_and(|request| request.live) { data.recording = 0 }
        let request = data.requests.get_mut(&sent.request).ok_or_else(|| missing("request"))?;
        let mut next = request.clone();
        let number = match sent.text.filter(|_| next.live) {
            Some(text) => next.lines.iter().position(|line| line.text == text).unwrap_or_else(|| {
                next.lines.push(Line { name: format!("{:02}", next.lines.len() + 1), text, asked: None, chosen: None, takes: vec![] }); next.lines.len() - 1
            }),
            None => sent.line,
        };
        let line = next.lines.get_mut(number).ok_or_else(|| missing("line"))?;
        // The page sends it again when the first answer got lost.
        if line.takes.iter().any(|take| take.id == sent.id) { return Ok(Json(json!({ "saved": true }))) }
        let file = format!("{}-take{}.wav", line.name, line.takes.len() + 1);
        write_whole(&folder(&sent.request).join(&file), &body).map_err(broken)?;
        // One that comes in after the agent got its answer changes nothing, and one that was cut off doesn't replace a whole one.
        if next.status == "open" && !next.live && !(mic.cut && line.chosen.is_some()) { line.chosen = Some(sent.id.clone()) }
        let mut take = Take { id: sent.id.clone(), file, recorded: sent.at.unwrap_or_else(now), sound, mic, problems, hearing: None, said: line.text.clone(), accepted: false, speech: voice.map(|voice| (voice.from, voice.to)), level: None };
        take.keep_level(&folder(&sent.request), louder).map_err(broken)?;
        line.takes.push(take);
        // The last one in which they said something: going back to a line in silence doesn't undo it.
        if next.status == "open" && next.live { line.chosen = line.takes.iter().filter(|take| take.speech.is_some()).max_by_key(|take| (!take.mic.cut, take.recorded)).map(|take| take.id.clone()) }
        save(&next)?; *request = next;
        drop(data);
        let _ = app.listen.send((sent.request, number, sent.id, None)); app.tell();
        Ok(Json(json!({ "saved": true })))
    }).await.map_err(broken)?
}

/// Which bytes a Range header asks for. Safari only plays sound from a server that can send a part of it.
fn part(range: &str, size: usize) -> Option<(usize, usize)> {
    let (from, to) = range.strip_prefix("bytes=")?.split_once('-')?;
    let (start, end) = match (from.parse::<usize>(), to.parse::<usize>()) {
        (Ok(from), Ok(to)) => (from, to.min(size - 1)), (Ok(from), Err(_)) if to.is_empty() => (from, size - 1),
        (Err(_), Ok(last)) if from.is_empty() => (size.saturating_sub(last), size - 1), _ => return None,
    };
    (start <= end && start < size).then_some((start, end))
}

async fn play(State(app): Shared, At((_, id, name)): At<(String, String, String)>, headers: HeaderMap) -> Result<Response, Fail> {
    let file = {
        let data = app.data();
        let wanted = name.trim_end_matches(".wav");
        let take = data.requests.get(&id).and_then(|request| request.lines.iter().flat_map(|line| &line.takes).find(|take| take.id == wanted)).ok_or_else(|| missing("take"))?;
        folder(&id).join(take.plays())
    };
    let kind = [(header::CONTENT_TYPE, "audio/wav"), (header::ACCEPT_RANGES, "bytes")];
    let Some(range) = headers.get(header::RANGE).and_then(|value| value.to_str().ok()) else { return Ok((kind, fs::read(file).map_err(broken)?).into_response()) };
    let file = fs::File::open(file).map_err(broken)?;
    let size = file.metadata().map_err(broken)?.len() as usize;
    Ok(match part(range, size) {
        Some((start, end)) => {
            let mut sound = vec![0; end - start + 1];
            file.read_exact_at(&mut sound, start as u64).map_err(broken)?;
            (StatusCode::PARTIAL_CONTENT, kind, [(header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}"))], sound).into_response()
        }
        None => (StatusCode::RANGE_NOT_SATISFIABLE, [(header::CONTENT_RANGE, format!("bytes */{size}"))]).into_response(),
    })
}

/// Listens to one take after another: a long one uses the whole speech engine.
async fn listen(app: Arc<App>, mut queue: mpsc::UnboundedReceiver<ToHear>) {
    while let Some((id, number, take, before)) = queue.recv().await {
        let job = {
            let data = app.data();
            let Some((request, line)) = data.requests.get(&id).and_then(|request| Some((request, request.lines.get(number)?))) else { continue };
            let Some(take) = line.takes.iter().find(|other| other.id == take) else { continue };
            // Around the words of this line are those of the lines before and after it.
            if request.live && take.speech.is_none() { continue }
            (folder(&id).join(take.plays()), line.text.clone(), request.language.clone(), take.sound.seconds, take.speech.filter(|_| request.live))
        };
        let own = job.4.and_then(|(from, to)| {
            let file = job.0.with_extension("words.wav");
            write_whole(&file, &sound::cut(&fs::read(&job.0).ok()?, from - 0.1, to + 0.1)?).ok()?; Some(file)
        });
        let heard = match before { Some(before) => hearing::compare(&before, &job.1, &job.2).await, None => hearing::hear(own.as_ref().unwrap_or(&job.0), &job.1, &job.2, job.3).await };
        if let Some(own) = own { let _ = fs::remove_file(own); }
        let mut data = app.data();
        if let Some(request) = data.requests.get_mut(&id) {
            let line = &mut request.lines[number];
            // When the words were changed meanwhile, this take is in the queue again.
            if line.text != job.1 { continue }
            if let Some(take) = line.takes.iter_mut().find(|other| other.id == take) { take.hearing = Some(heard) }
            let _ = save(request);
        }
        drop(data); app.tell();
    }
}

// Agents

#[derive(Deserialize)]
struct NewLine { name: String, text: String }
#[derive(Deserialize)]
struct Ask { lines: Vec<NewLine>, language: String, from: String, cwd: String, out: Option<String>, on: Option<String>, no_open: bool, inside: bool, #[serde(default)] live: bool }

async fn ask(State(app): Shared, Json(ask): Json<Ask>) -> Answer {
    if ask.lines.is_empty() != ask.live || ask.lines.iter().any(|line| line.name.contains('/') || line.name.starts_with('.')) { return Err(fail(StatusCode::BAD_REQUEST, "Bad lines")) }
    let request = Asked {
        id: random(3), from: ask.from, cwd: ask.cwd, out: ask.out, language: ask.language, created: now(), status: "open".into(), delivered: false, opened: ask.no_open || ask.inside, on: ask.on, inside: ask.inside, live: ask.live,
        lines: ask.lines.into_iter().map(|line| Line { name: line.name, text: line.text, asked: None, chosen: None, takes: vec![] }).collect(),
    };
    make_folder(&folder(&request.id)).map_err(broken)?; save(&request)?;
    let id = request.id.clone();
    app.data().requests.insert(id.clone(), request);
    Ok(Json(json!({ "id": id, "link": format!("{}?r={id}", app.link) })))
}

#[derive(Deserialize)]
struct Wait { request: String, block: Option<String> }

/// Keeps the answer back until the request is finished. While it does, the page knows that an agent waits.
async fn wait(State(app): Shared, Query(Wait { request: id, mut block }): Query<Wait>) -> Answer {
    let mut news = app.changed.subscribe();
    if let Some(answer) = app.answer(&id)? { return Ok(Json(answer)) }
    let title = { let mut data = app.data(); *data.waiters.entry(id.clone()).or_default() += 1; let request = &data.requests[&id]; if request.inside { block = None } request.title() };
    let _here = Here { app: app.clone(), page: false, waits: Some((id.clone(), block.clone())) };
    app.tell(); app.queue();
    if let Some(block) = block {
        let text = format!("{title}: {}?r={id}", app.link);
        tokio::spawn(async move { rex::flag(&block, Some(&text)).await });
    }
    loop {
        if let Some(answer) = app.answer(&id)? { return Ok(Json(answer)) }
        news.changed().await.map_err(broken)?;
    }
}

async fn requests(State(app): Shared) -> Json<Value> {
    Json(json!(app.data().requests.values().filter(|r| !r.inside).map(|r| json!({ "id": r.id, "cwd": r.cwd, "status": r.status, "delivered": r.delivered, "created": r.created })).collect::<Vec<_>>()))
}
async fn delivered(State(app): Shared, Json(of): Json<One>) -> Answer {
    let mut data = app.data();
    let request = data.requests.get_mut(&of.request).ok_or_else(|| missing("request"))?;
    request.delivered = true; save(request)?;
    Ok(Json(json!({})))
}

// What somebody does on the page

#[derive(Deserialize)]
struct One { request: String }
#[derive(Deserialize)]
struct Choice { request: String, line: usize, take: String }
#[derive(Deserialize)]
struct Words { request: String, line: usize, text: String }
#[derive(Deserialize)]
struct Busy { recording: Option<bool>, failed: Option<String> }
#[derive(Deserialize)]
struct Show { request: String, on: Option<String>, /** They asked for it themselves, so it doesn't wait for its turn. */ #[serde(default)] now: bool }
#[derive(Deserialize)]
struct Other { app: String, id: String, on: Option<String> }

async fn choose(State(app): Shared, Json(choice): Json<Choice>) -> Answer {
    app.change(&choice.request, |request| {
        let line = request.lines.get_mut(choice.line).filter(|line| line.takes.iter().any(|take| take.id == choice.take)).ok_or_else(|| missing("take"))?;
        line.chosen = Some(choice.take); Ok(())
    })
}
/// The take is fine as it is, whatever the Mac heard.
async fn accept(State(app): Shared, Json(choice): Json<Choice>) -> Answer {
    app.change(&choice.request, |request| {
        let take = request.lines.get_mut(choice.line).and_then(|line| line.takes.iter_mut().find(|take| take.id == choice.take)).ok_or_else(|| missing("take"))?;
        take.accepted = true; Ok(())
    })
}
/// Changes the words of a line, and compares its takes with the new ones.
async fn reword(State(app): Shared, Json(new): Json<Words>) -> Answer {
    let text = new.text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() { return Err(fail(StatusCode::BAD_REQUEST, "A line needs words")) }
    let mut again = vec![];
    let answer = app.change(&new.request, |request| {
        let line = request.lines.get_mut(new.line).ok_or_else(|| missing("line"))?;
        if line.text == text { return Ok(()) }
        let before = std::mem::replace(&mut line.text, text);
        let asked = line.asked.take().unwrap_or(before);
        if asked != line.text { line.asked = Some(asked) }
        for take in &mut line.takes { take.accepted = false; again.push((take.id.clone(), take.hearing.take().and_then(|hearing| hearing["heard"].as_str().map(String::from)))) }
        Ok(())
    })?;
    for (take, before) in again { let _ = app.listen.send((new.request.clone(), new.line, take, before)); }
    Ok(answer)
}
async fn finish(State(app): Shared, Json(of): Json<One>) -> Answer {
    app.change(&of.request, |request| { request.status = if request.lines.iter().all(|line| line.takes.is_empty()) { "declined" } else { "done" }.into(); Ok(()) })
}
async fn busy(State(app): Shared, Json(busy): Json<Busy>) -> Json<Value> {
    let mut data = app.data();
    data.used = now();
    if let Some(recording) = busy.recording { data.recording = if recording { now() + 30 * MINUTE } else { 0 } }
    if let Some(text) = busy.failed { eprintln!("{} The microphone didn't start: {}", now(), text.chars().filter(|c| !c.is_control()).take(300).collect::<String>()) }
    Json(json!({}))
}
async fn devices() -> Json<Value> { Json(json!(rex::devices().await.unwrap_or_default())) }

/// Where another tool's program is.
fn installed(program: &str) -> Option<PathBuf> {
    // PATH first, as a test puts its own programs there. It is that of whichever agent started this server, so it may miss some.
    let path = std::env::var_os("PATH").unwrap_or_default();
    let beside = std::env::current_exe().ok().and_then(|own| own.parent().map(PathBuf::from)).into_iter();
    let places = std::env::split_paths(&path).chain(beside).chain(std::env::home_dir().map(|home| home.join(".local/bin")));
    places.map(|place| place.join(program)).find(|file| file.is_file())
}

/// Whether rex-browser shows it as a tab in its own page, so that they need no second one. If not, it opens as a page.
async fn in_tab(id: &str, on: Option<&str>) -> bool {
    let Some(browser) = installed("rex-browser-do") else { return false };
    let mut words = vec!["show-tab", "rex-recorder", id];
    if let Some(on) = on { words.extend(["--on", on]) }
    rex::run(&browser.to_string_lossy(), &words, None).await.is_ok()
}

/// Opens the page on a device. By itself it does that once, when nothing else has their attention. A page that is in use right now shows
/// this request by itself after the one it is on.
async fn show(State(app): Shared, Json(show): Json<Show>) -> Answer {
    let id = show.request;
    let (on, me, in_use) = {
        let data = app.data();
        let request = data.requests.get(&id).ok_or_else(|| missing("request"))?;
        if request.status != "open" { return Err(fail(StatusCode::CONFLICT, "That request is finished")) }
        if request.opened && !show.now { return Ok(Json(json!({ "shown": null, "inside": request.inside }))) }
        let on = show.on.or(request.on.clone());
        let in_use = data.pages > 0 && (data.skipped.contains(&id) || on.is_none() && (now() < data.used + 3 * MINUTE || now() < data.recording));
        (on, data.waiting(request, 0), in_use && !show.now)
    };
    let shown = if in_use { "the page that is open now".into() } else {
        if !show.now && !queue::my_turn(&app.queue(), &me) { return Err(fail(StatusCode::CONFLICT, "They are busy with something else")) }
        if on.as_deref() != Some("here") && in_tab(&id, on.as_deref()).await { "rex-browser".into() } else { rex::open_on(&format!("{}?r={id}", app.link), on.as_deref()).await.map_err(|error| {
            // With no device at all, the other tools can't open anything either, so this one keeps its place.
            if error != rex::NOBODY { app.data().skipped.insert(id.clone()); }
            fail(StatusCode::BAD_GATEWAY, error)
        })? }
    };
    let mut data = app.data();
    if !in_use { data.used = now() }
    if let Some(request) = data.requests.get_mut(&id) { request.opened = true; save(request)? }
    drop(data); app.queue();
    Ok(Json(json!({ "shown": shown })))
}

/// Opens what waits in another tool, on the device they are on.
async fn next(Json(other): Json<Other>) -> Answer {
    let program = queue::program(&other.app).filter(|_| queue::good_id(&other.id)).ok_or_else(|| fail(StatusCode::BAD_REQUEST, "Bad request"))?;
    let mut words = vec!["show-waiting", &other.id];
    if let Some(on) = &other.on { words.extend(["--on", on]) }
    let file = installed(program).ok_or_else(|| fail(StatusCode::NOT_FOUND, format!("{program} is not installed on this Mac")))?;
    rex::run(&file.to_string_lossy(), &words, None).await.map(|_| Json(json!({}))).map_err(|error| fail(StatusCode::BAD_GATEWAY, error))
}

// The server

/// Only somebody with the link gets in. The host name keeps out a website that points its own name at this Mac.
async fn guard(State(app): Shared, request: Request, next: Next) -> Response {
    let host = request.headers().get(header::HOST).and_then(|host| host.to_str().ok()).unwrap_or_default();
    let given = request.uri().path().split('/').nth(1).unwrap_or_default();
    // Hashes are compared, so the time it takes says nothing about the secret.
    if !["localhost", "127.0.0.1"].contains(&host.rsplit_once(':').map_or(host, |(name, _)| name)) || hash(given.as_bytes()) != hash(app.secret.as_bytes()) { return fail(StatusCode::NOT_FOUND, "Not found").into_response() }
    let mut response = next.run(request).await;
    response.headers_mut().insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    response.headers_mut().insert(header::REFERRER_POLICY, "no-referrer".parse().unwrap());
    response
}

fn router(app: Arc<App>) -> Router {
    Router::new()
        .route("/{secret}/", get(page)).route("/{secret}/icon.svg", get(|| async { ([("content-type", "image/svg+xml")], include_str!("../docs/logo.svg")) })).route("/{secret}/events", get(events)).route("/{secret}/take", put(keep)).route("/{secret}/take/{request}/{take}", get(play))
        .route("/{secret}/ping", get(|| async { Json(json!({ "app": "rex-recorder" })) }))
        .route("/{secret}/ask", post(ask)).route("/{secret}/wait", get(wait)).route("/{secret}/requests", get(requests)).route("/{secret}/delivered", post(delivered))
        .route("/{secret}/choose", post(choose)).route("/{secret}/accept", post(accept)).route("/{secret}/words", post(reword)).route("/{secret}/finish", post(finish)).route("/{secret}/busy", post(busy)).route("/{secret}/devices", get(devices)).route("/{secret}/show", post(show)).route("/{secret}/next", post(next))
        .layer(DefaultBodyLimit::max(1 << 30)).layer(middleware::from_fn_with_state(app.clone(), guard)).with_state(app)
}

/// Which file the program is in, and when that last changed. An archive sets the usual date itself, but not this one.
fn program_file() -> Option<(u64, u64)> {
    let about = fs::metadata(std::env::current_exe().ok()?).ok()?;
    Some((about.ino(), about.ctime() as u64))
}

pub async fn main() -> Result<(), String> {
    let text = |error: std::io::Error| error.to_string();
    let secret = secret().map_err(text)?;
    let listener = match TcpListener::bind(("127.0.0.1", port())).await {
        Ok(listener) => listener,
        // Two agents asked at the same moment, and the other server was first.
        Err(_) if tokio::task::spawn_blocking(|| running(Some(port()))).await.is_ok_and(|link| link.is_some()) => return Ok(()),
        Err(_) => TcpListener::bind(("127.0.0.1", 0)).await.map_err(text)?,
    };
    let port = listener.local_addr().map_err(text)?.port();
    queue::clean();
    let mut data = Data { quiet: now(), ..Data::default() };
    make_folder(&home().join("requests")).map_err(text)?;
    for entry in fs::read_dir(home().join("requests")).map_err(text)?.flatten() {
        match read_json::<Asked>(&entry.path().join("request.json")) { Ok(request) => { data.requests.insert(request.id.clone(), request); } Err(error) => eprintln!("{}: {error}", entry.path().display()) }
    }
    let (listen_to, queue) = mpsc::unbounded_channel();
    for request in data.requests.values() { for (number, line) in request.lines.iter().enumerate() { for take in line.takes.iter().filter(|take| take.hearing.is_none()) {
        let _ = listen_to.send((request.id.clone(), number, take.id.clone(), None));
    } } }
    let app = Arc::new(App { link: link_to(port).map_err(text)?, secret, data: Mutex::new(data), changed: watch::channel(()).0, queue: Mutex::default(), others: watch::channel(vec![]).0, listen: listen_to });
    tokio::spawn(listen(app.clone(), queue));
    save_port(port).map_err(text)?;
    let (watched, mine) = (app.clone(), program_file());
    let quiet = async move {
        loop {
            tokio::time::sleep(Duration::from_secs(2)).await;
            let others = queue::others(watched.queue());
            // Only what a page shows: that they are busy elsewhere changes nothing there.
            watched.others.send_if_modified(|old| { let new = old.len() != others.len() || old.iter().zip(&others).any(|(a, b)| (&a.app, &a.id, &a.title) != (&b.app, &b.id, &b.title)); if new { *old = others } new });
            let mut data = watched.data();
            // After an update an agent that waits starts the new one at once. A page alone can't, so it keeps this one.
            let free = (data.pages == 0 || !data.waiters.is_empty()) && now() > data.recording && now() > data.used + 10_000;
            if free && program_file().is_some_and(|new| Some(new) != mine && new.1 * 1000 + 5_000 < now()) { eprintln!("There is a new rex-recorder, so this one ends"); break }
            if data.pages > 0 || !data.waiters.is_empty() { data.quiet = now() } else if now() > data.quiet + IDLE { break }
        }
    };
    let mut stop = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).map_err(text)?;
    tokio::select! {
        done = async { axum::serve(listener, router(app.clone())).await } => done.map_err(text)?,
        () = quiet => (), _ = stop.recv() => (), _ = tokio::signal::ctrl_c() => (),
    }
    let _ = queue::write(&mut app.queue.lock().unwrap_or_else(|poisoned| poisoned.into_inner()), vec![]);
    // An agent that waits starts it again at once, and their open page still needs the way here.
    let waited_for = !app.data().waiters.is_empty();
    if !waited_for { let _ = tokio::time::timeout(Duration::from_secs(3), rex::close_forwards(port)).await; }
    // Pages that are still open would keep it waiting.
    std::process::exit(0)
}

#[cfg(test)]
mod tests {
    use super::part;
    #[test] fn parts_of_a_file() {
        assert_eq!(["bytes=0-1", "bytes=5-", "bytes=-3", "bytes=2-99", "bytes=10-", "bytes=x", "bytes=5-2"].map(|range| part(range, 10)), [Some((0, 1)), Some((5, 9)), Some((7, 9)), Some((2, 9)), None, None, None]);
    }
}
