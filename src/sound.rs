//! What can be measured in a take.
use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

/// Reads a mono WAV of 24 bits, as the page makes it, into samples from -1 to 1.
pub fn read_wav(file: &[u8]) -> Result<(u32, Vec<f32>), String> {
    let number = |at: usize, size: usize| file[at..at + size].iter().rev().fold(0u32, |sum, byte| sum << 8 | *byte as u32);
    if file.len() < 44 || &file[..4] != b"RIFF" || &file[8..16] != b"WAVEfmt " { return Err("This is not a WAV file".into()) }
    if number(20, 2) != 1 || number(22, 2) != 1 || number(34, 2) != 24 || &file[36..40] != b"data" { return Err("This is not a mono WAV of 24 bits".into()) }
    let (rate, size) = (number(24, 4), number(40, 4) as usize);
    if size != file.len() - 44 || size % 3 != 0 || size == 0 || rate == 0 { return Err("This WAV file is not whole".into()) }
    let samples = file[44..].chunks_exact(3).map(|b| (i32::from_le_bytes([0, b[0], b[1], b[2]]) >> 8) as f32 / 8388608.0).collect();
    Ok((rate, samples))
}

/// The other way around.
fn wav(samples: impl ExactSizeIterator<Item = f64>, rate: u32) -> Vec<u8> {
    let size = samples.len() as u32 * 3;
    let mut out = [b"RIFF".as_slice(), &(36 + size).to_le_bytes(), b"WAVEfmt ", &16u32.to_le_bytes(), &1u16.to_le_bytes(), &1u16.to_le_bytes(), &rate.to_le_bytes(),
        &(rate * 3).to_le_bytes(), &3u16.to_le_bytes(), &24u16.to_le_bytes(), b"data", &size.to_le_bytes()].concat();
    out.reserve(size as usize);
    for s in samples { out.extend(&((s * 8388608.0).round().clamp(-8388608.0, 8388607.0) as i32).to_le_bytes()[..3]) }
    out
}

/// A part of a take, in seconds.
pub fn cut(file: &[u8], from: f64, to: f64) -> Option<Vec<u8>> {
    let (rate, samples) = read_wav(file).ok()?;
    let at = |seconds: f64| ((seconds * rate as f64) as usize).min(samples.len());
    Some(wav(samples.get(at(from)..at(to))?.iter().map(|s| *s as f64), rate))
}

fn db(power: f64) -> f64 { 10.0 * power.log10() }
fn tenth(value: f64) -> f64 { (value * 10.0).round() / 10.0 }

/// Loudness in LUFS after ITU-R BS.1770, for one channel. None when all of it is too quiet to count.
pub fn loudness(samples: &[f32], rate: u32) -> Option<f64> {
    let rate = rate as f64;
    let filter = |input: Vec<f64>, [b0, b1, b2, a1, a2]: [f64; 5]| {
        let (mut x1, mut x2, mut y1, mut y2) = (0.0, 0.0, 0.0, 0.0);
        input.into_iter().map(|x| {
            let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            (x2, x1, y2, y1) = (x1, x, y1, y); y
        }).collect::<Vec<f64>>()
    };
    let shelf = {
        let (k, q) = ((PI * 1681.974450955533 / rate).tan(), 0.7071752369554196);
        let high = 10f64.powf(3.999843853973347 / 20.0); let band = high.powf(0.4996667741545416); let a0 = 1.0 + k / q + k * k;
        [(high + band * k / q + k * k) / a0, 2.0 * (k * k - high) / a0, (high - band * k / q + k * k) / a0, 2.0 * (k * k - 1.0) / a0, (1.0 - k / q + k * k) / a0]
    };
    let pass = {
        let (k, q) = ((PI * 38.13547087602444 / rate).tan(), 0.5003270373238773); let a0 = 1.0 + k / q + k * k;
        [1.0, -2.0, 1.0, 2.0 * (k * k - 1.0) / a0, (1.0 - k / q + k * k) / a0]
    };
    let heard = filter(filter(samples.iter().map(|s| *s as f64).collect(), shelf), pass);
    // A take shorter than one block of 0.4 s is measured as one block.
    let (step, mean) = ((rate / 10.0).round() as usize, |list: &[f64]| list.iter().sum::<f64>() / list.len() as f64);
    let blocks = heard.windows((step * 4).min(heard.len()).max(1)).step_by(step).map(|block| mean(&block.iter().map(|x| x * x).collect::<Vec<_>>()));
    let loud: Vec<f64> = blocks.filter(|power| db(*power) - 0.691 > -70.0).collect();
    if loud.is_empty() { return None }
    let gate = mean(&loud) / 10.0;
    Some(db(mean(&loud.into_iter().filter(|power| *power > gate).collect::<Vec<_>>())) - 0.691)
}

const WINDOW: usize = 2048;

fn fft(re: &mut [f64], im: &mut [f64]) {
    let size = re.len();
    let mut j = 0;
    for i in 1..size {
        let mut bit = size >> 1;
        while j & bit != 0 { j ^= bit; bit >>= 1 }
        j ^= bit;
        if i < j { re.swap(i, j); im.swap(i, j) }
    }
    let mut length = 2;
    while length <= size {
        for k in 0..length / 2 {
            let (sin, cos) = (-2.0 * PI * k as f64 / length as f64).sin_cos();
            for i in (k..size).step_by(length) {
                let j = i + length / 2;
                let (r, m) = (re[j] * cos - im[j] * sin, re[j] * sin + im[j] * cos);
                (re[j], im[j]) = (re[i] - r, im[i] - m);
                re[i] += r; im[i] += m;
            }
        }
        length *= 2;
    }
}

/// How strong the sound is between pairs of frequencies, in dB, over the loudest parts of the take.
fn bands(samples: &[f32], rate: u32, wanted: &[(f64, f64)]) -> Vec<f64> {
    let mut parts: Vec<&[f32]> = samples.chunks_exact(WINDOW).collect();
    let power = |part: &[f32]| part.iter().map(|s| (*s as f64).powi(2)).sum::<f64>();
    // Never negative, so the bits sort as the number does.
    parts.sort_by_cached_key(|part| std::cmp::Reverse(power(part).to_bits()));
    parts.truncate(40);
    let mut totals = vec![0.0; wanted.len()];
    for part in &parts {
        // Blackman-Harris: its side lobes are low enough to see an empty band next to a loud voice.
        let mut re: Vec<f64> = part.iter().enumerate().map(|(i, s)| {
            let p = 2.0 * PI * i as f64 / WINDOW as f64;
            *s as f64 * (0.35875 - 0.48829 * p.cos() + 0.14128 * (2.0 * p).cos() - 0.01168 * (3.0 * p).cos())
        }).collect();
        let mut im = vec![0.0; WINDOW];
        fft(&mut re, &mut im);
        for ((low, high), total) in wanted.iter().zip(&mut totals) {
            let at = |hz: f64| (hz * WINDOW as f64 / rate as f64) as usize;
            let range = at(*low).min(WINDOW / 2 - 1)..at(*high).min(WINDOW / 2);
            let count = range.len().max(1);
            *total += range.map(|i| re[i] * re[i] + im[i] * im[i]).sum::<f64>() / count as f64 / (WINDOW * WINDOW * parts.len()) as f64;
        }
    }
    totals.into_iter().map(|power| db(power + 1e-20)).collect()
}

pub struct Voice { pub from: f64, pub to: f64, /** How far it is above the noise of the room, in dB. */ pub over: f64 }

/// Where the words start and end, in seconds. The room is quiet before and after, except for the key or the tap that starts and stops it.
pub fn voice(file: &[u8]) -> Option<Voice> { voice_between(file, None, None) }

/// The same for one line of many: `began` is when its words came on the screen, and `ended` when the next ones did. People finish a line
/// after that or start before, so the words are taken from pause to pause. Without a pause near it, nothing is left out.
pub fn voice_between(file: &[u8], began: Option<f64>, ended: Option<f64>) -> Option<Voice> {
    let (rate, samples) = read_wav(file).ok()?;
    let size = rate as usize / 100;
    let levels: Vec<f64> = samples.chunks_exact(size).map(|part| {
        // Without the rumble of a desk or a fan, which can be louder than a soft word.
        let mean = part.iter().map(|s| *s as f64).sum::<f64>() / size as f64;
        db(part.iter().map(|s| (*s as f64 - mean).powi(2)).sum::<f64>() / size as f64 + 1e-12)
    }).collect();
    let mut sorted = levels.clone();
    sorted.sort_by(f64::total_cmp);
    let (quiet, loud) = (*sorted.get(sorted.len() / 20)?, sorted[sorted.len() * 19 / 20]);
    if loud < quiet + 12.0 { return None }
    // A word is well above the room for 80 ms or more. A click is shorter, and a breath is softer.
    let sure = quiet + (loud - quiet) * 0.55;
    let words: Vec<(usize, usize)> = levels.chunk_by(|a, b| (*a > sure) == (*b > sure)).scan(0, |at, part| { let from = *at; *at += part.len(); Some((from, *at, part[0] > sure)) })
        .filter(|(from, to, over)| *over && to - from >= 8).map(|(from, to, _)| (from, to)).collect();
    // The page keeps a second on both sides. A long pause there is a better place than a short one a little nearer.
    let pause = |mark: f64| {
        let (mark, calm) = (mark * 100.0, quiet + (loud - quiet) * 0.35);
        let (start, end) = (((mark - 100.0).max(0.0) as usize).min(levels.len()), ((mark + 100.0).max(0.0) as usize).min(levels.len()));
        levels[start..end].chunk_by(|a, b| (*a > calm) == (*b > calm)).scan(start, |at, part| { let from = *at; *at += part.len(); Some((from as f64, *at as f64, part[0] <= calm)) })
            .filter(|(from, to, calm)| *calm && to - from >= 20.0).map(|(from, to, _)| ((from - mark).max(mark - to).max(0.0) - (to - from) / 2.0, (from + to) / 2.0))
            .min_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, middle)| middle as usize)
    };
    let (first, end) = (began.and_then(pause).unwrap_or(0), ended.and_then(pause).unwrap_or(levels.len()));
    let words: Vec<(usize, usize)> = words.into_iter().filter(|(from, to)| *from >= first && *to <= end).collect();
    // From there on out to where the soft first and last sounds, such as an "h" or an "s", sink into the room.
    let soft = quiet + (loud - quiet) * 0.15;
    let heard = |at: &usize| levels[*at] > soft;
    let (mut from, mut to) = (words.first()?.0, words.last()?.1);
    while let Some(at) = (from.saturating_sub(4).max(first)..from).find(heard) { from = at }
    while let Some(at) = (to..(to + 4).min(end)).rev().find(heard) { to = at + 1 }
    // The middle one of what isn't speech, as a click there says nothing about the room.
    let mut room = [&levels[first..from], &levels[to..end]].concat();
    room.sort_by(f64::total_cmp);
    let spoken: Vec<f64> = levels[from..to].iter().filter(|level| **level > sure).map(|level| 10f64.powf(level / 10.0)).collect();
    let over = db(spoken.iter().sum::<f64>() / spoken.len() as f64) - room.get(room.len() / 2).unwrap_or(&quiet);
    Some(Voice { from: from as f64 / 100.0, to: to as f64 / 100.0, over })
}

/// As loud as the drafts that the takes go into. An iPad gives its microphone's sound up to 40 dB lower.
const TARGET: f64 = -18.0;
const MOST: f64 = 36.0;
/// A little under -1.5 dB, for what the measuring of the peaks between samples misses.
const CEILING: f64 = -1.6;

/// The highest point of the wave near each sample, also between two samples, where a loudspeaker can go higher than either.
fn true_peaks(samples: &[f32]) -> Vec<f32> {
    let steps: Vec<Vec<f32>> = (1..4).map(|step| (-7..=8).map(|k| {
        let x = k as f64 - step as f64 / 4.0;
        ((PI * x).sin() / (PI * x) * (0.5 + 0.5 * (PI * x / 8.5).cos())) as f32
    }).collect()).collect();
    let mut peaks: Vec<f32> = samples.iter().map(|s| s.abs()).collect();
    for i in 7..samples.len().saturating_sub(8) {
        let near = &samples[i - 7..=i + 8];
        let between = steps.iter().map(|step| step.iter().zip(near).map(|(a, b)| a * b).sum::<f32>().abs()).fold(0.0, f32::max);
        peaks[i] = peaks[i].max(between); peaks[i + 1] = peaks[i + 1].max(between);
    }
    peaks
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Level { pub gain_db: f64, pub lufs: Option<f64>, pub peak_db: f64 }

/// The take at the loudness of a draft: one gain for all of it, by the spoken part. A click that would be too loud then is held down for
/// that moment only. Also gives the shape of it, for the page.
pub fn level(file: &[u8], from: f64, to: f64) -> Option<(Vec<u8>, Level, Vec<u8>)> {
    let (rate, samples) = read_wav(file).ok()?;
    let at = |seconds: f64| ((seconds * rate as f64) as usize).min(samples.len());
    let gain_db = tenth((TARGET - loudness(&samples[at(from)..at(to)], rate)?).min(MOST));
    let (gain, top) = (10f64.powf(gain_db / 20.0) as f32, 10f64.powf(CEILING / 20.0) as f32);
    let loud: Vec<f32> = samples.iter().map(|s| s * gain).collect();
    let need: Vec<f32> = true_peaks(&loud).into_iter().map(|peak| (top / peak).min(1.0)).collect();
    // It goes down over the 5 ms before a peak and comes back over about 60 ms, so that it isn't heard as a click itself.
    let (ahead, back) = (rate as usize / 200, 1.0 - (-1.0 / (0.06 * rate as f32)).exp());
    let (mut lowest, mut held, mut sum, mut last) = (std::collections::VecDeque::<usize>::new(), 1f32, ahead as f64 + 1.0, std::collections::VecDeque::from(vec![1f32; ahead + 1]));
    let mut out = Vec::with_capacity(loud.len());
    for i in 0..loud.len() + ahead {
        if let Some(new) = need.get(i) { while lowest.back().is_some_and(|at| need[*at] >= *new) { lowest.pop_back(); } lowest.push_back(i) }
        while lowest.front().is_some_and(|at| at + ahead < i) { lowest.pop_front(); }
        held = (held + (1.0 - held) * back).min(lowest.front().map_or(1.0, |at| need[*at]));
        sum += held as f64 - last.pop_front().unwrap_or(1.0) as f64; last.push_back(held);
        if i >= ahead { out.push(loud[i - ahead] * (sum / (ahead as f64 + 1.0)) as f32) }
    }
    let peak = true_peaks(&out).into_iter().fold(0.0, f32::max);
    let bars = (0..150).map(|bar| (out[bar * out.len() / 150..(bar + 1) * out.len() / 150].iter().fold(0f32, |peak, s| peak.max(s.abs())) * 100.0).round() as u8).collect();
    Some((wav(out.iter().map(|s| *s as f64), rate), Level { gain_db, lufs: loudness(&out, rate).map(tenth), peak_db: tenth(2.0 * db(peak as f64)) }, bars))
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Sound {
    pub seconds: f64, pub rate: u32, pub lufs: Option<f64>, pub peak_db: Option<f64>,
    /// How often it was too loud, and how often it dropped out.
    pub clipped: u32, pub gaps: u32,
    /// The rate the sound really has, when it was stretched from a lower one.
    pub narrow: Option<u32>,
}

pub fn measure(file: &[u8]) -> Result<Sound, String> {
    let (rate, samples) = read_wav(file)?;
    let (mut peak, mut clipped, mut run, mut zeros, mut gaps, mut sounded) = (0f32, 0, 0, 0, 0, false);
    // The first second is the quiet one before Speak, when a browser may still be starting.
    for (at, sample) in samples.iter().enumerate() {
        let size = sample.abs();
        peak = peak.max(size);
        run = if size >= 0.999 { run + 1 } else { 0 };
        if run == 3 { clipped += 1 }
        if size == 0.0 { zeros += 1 } else { if sounded && zeros >= 128 && at > rate as usize { gaps += 1 } zeros = 0; sounded = true }
    }
    let levels = bands(&samples, rate, &[(300.0, 3000.0), (8500.0, 11500.0), (12500.0, 15500.0)]);
    // Sound that was made for a lower rate has nothing at all above half of it. A real room always has some hiss.
    let narrow = match levels[..] { [voice, ..] if voice < -110.0 => None, [_, low, _] if low < -135.0 => Some(16000), [_, _, high] if high < -135.0 => Some(24000), _ => None };
    Ok(Sound {
        seconds: (samples.len() as f64 / rate as f64 * 1000.0).round() / 1000.0, rate,
        lufs: loudness(&samples, rate).map(tenth), peak_db: (peak > 0.0).then(|| tenth(2.0 * db(peak as f64))), clipped, gaps, narrow,
    })
}

/// What the browser said about the microphone, and what went wrong while recording.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Mic {
    pub label: Option<String>, pub sample_rate: Option<f64>, pub browser: Option<String>,
    pub echo_cancellation: Option<serde_json::Value>, pub noise_suppression: Option<serde_json::Value>, pub auto_gain_control: Option<serde_json::Value>,
    pub lost: f64, pub cut: bool,
    /// The shape of the take, as the page draws it: the loudest moment in each of 150 slices, up to 100.
    pub bars: Vec<u8>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Problem { pub code: String, pub message: String }

/// `over` is how far the voice is above the noise of the room, in dB.
pub fn problems(sound: &Sound, mic: &Mic, over: Option<f64>) -> Vec<Problem> {
    let mut found = vec![];
    let mut add = |code: &str, message: String| found.push(Problem { code: code.into(), message });
    if sound.rate != 48000 { add("rate", format!("Recorded at {} Hz, not 48000.", sound.rate)) }
    let given = mic.sample_rate.filter(|rate| *rate > 0.0 && *rate < 44100.0).map(|rate| rate as u32);
    if let Some(rate) = sound.narrow.or(given) { add("narrow", format!("The microphone only gave {} kHz sound. Bluetooth earphones do that.", rate as f64 / 1000.0)) }
    let on = |value: &Option<serde_json::Value>| value.as_ref().is_some_and(|v| *v != serde_json::json!(false) && !v.is_null() && *v != serde_json::json!("none"));
    let kept: Vec<_> = [("echo cancellation", &mic.echo_cancellation), ("noise suppression", &mic.noise_suppression), ("auto gain", &mic.auto_gain_control)].into_iter().filter(|(_, v)| on(v)).map(|(name, _)| name).collect();
    if !kept.is_empty() { add("processed", format!("The browser kept changing the sound: {}.", kept.join(", "))) }
    if sound.clipped > 0 { add("clipped", "Too loud: the sound is clipped.".into()) }
    if sound.peak_db.is_none_or(|peak| peak < -50.0) { add("silent", "Almost no sound in it.".into()) }
    // Making it louder would only make the noise louder too.
    else if over.is_none_or(|over| over < 20.0) { add("noise", "Your voice is close to the noise. Come nearer to the microphone.".into()) }
    if sound.gaps > 0 { add("gaps", format!("The sound dropped out {} {}.", sound.gaps, if sound.gaps == 1 { "time" } else { "times" })) }
    // Clocks never agree completely, so a long take may be off by a little more.
    if mic.lost > 0.25 + sound.seconds * 0.005 { add("lost", format!("{:.2} seconds are missing.", mic.lost)) }
    if mic.cut { add("cut", "The recording was cut off before Stop.".into()) }
    found
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub fn wav(samples: &[f64], rate: u32) -> Vec<u8> { super::wav(samples.iter().copied(), rate) }
    /// A tone with some hiss, as every real room has.
    pub fn tone(hz: f64, level: f64, seconds: f64) -> Vec<f64> {
        let mut seed = 1u64;
        (0..(48000.0 * seconds) as usize).map(|i| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            level * (2.0 * PI * hz * i as f64 / 48000.0).sin() + ((seed >> 33) as f64 / (1u64 << 31) as f64 - 0.5) * 1e-4
        }).collect()
    }
    fn codes(file: &[u8], mic: Mic) -> Vec<String> { problems(&measure(file).unwrap(), &mic, Some(40.0)).into_iter().map(|p| p.code).collect() }

    #[test] fn samples_survive() {
        let given = [0.0, 0.5, -0.5, -1.0, 8388607.0 / 8388608.0, 1.0 / 8388608.0];
        let (rate, got) = read_wav(&wav(&given, 48000)).unwrap();
        assert_eq!((rate, got.iter().map(|s| *s as f64).collect::<Vec<_>>()), (48000, given.to_vec()));
    }
    #[test] fn a_file_that_is_not_whole_is_refused() {
        let file = wav(&tone(440.0, 0.1, 0.1), 48000);
        assert!(read_wav(&file[..file.len() - 3]).is_err()); assert!(read_wav(&file[..20]).is_err()); assert!(read_wav(b"").is_err());
    }
    #[test] fn loudness_of_the_reference_tone() {
        // BS.1770: a full-scale 997 Hz sine in one channel is -3.01 LUFS.
        let level = loudness(&read_wav(&wav(&tone(997.0, 1.0, 3.0), 48000)).unwrap().1, 48000).unwrap();
        assert!((level + 3.01).abs() < 0.05, "{level}");
        assert_eq!(loudness(&[0.0; 48000], 48000), None);
    }
    #[test] fn speech_is_found_between_the_clicks() {
        let mut take = tone(300.0, 0.0, 5.0);
        let mut add = |from: f64, to: f64, level: f64| for i in (from * 48000.0) as usize..(to * 48000.0) as usize { take[i] += level * (0.05 * i as f64).sin() };
        add(0.20, 0.23, 0.5); add(1.50, 1.56, 0.002); add(1.56, 2.20, 0.2); add(2.70, 3.40, 0.1); add(4.80, 4.84, 0.5);
        let Voice { from, to, .. } = voice(&wav(&take, 48000)).unwrap();
        assert!((from - 1.5).abs() < 0.03 && (to - 3.4).abs() < 0.03, "{from} {to}");
        assert!(voice(&wav(&tone(300.0, 0.0, 2.0), 48000)).is_none() && voice(b"").is_none());
    }
    #[test] fn a_line_gets_only_its_own_words() {
        let mut take = tone(300.0, 0.0, 8.0);
        for (from, to) in [(0.0, 0.7), (1.3, 2.0), (2.1, 5.2), (5.8, 8.0)] { for i in (from * 48000.0) as usize..(to * 48000.0) as usize { take[i] += 0.2 * (0.05 * i as f64).sin() } }
        let take = wav(&take, 48000);
        let near = |began, ended, from: f64, to: f64| { let got = voice_between(&take, began, ended).unwrap(); assert!((got.from - from).abs() < 0.03 && (got.to - to).abs() < 0.03, "{} {}", got.from, got.to) };
        near(None, None, 0.0, 8.0); near(Some(1.0), Some(5.5), 1.3, 5.2);
        // They still said the last word when the next line came, and had started this one before it came.
        near(Some(1.5), Some(4.9), 1.3, 5.2);
        // No pause near it: all of it stays.
        near(Some(1.0), Some(3.5), 1.3, 8.0);
        assert!(voice_between(&take, Some(0.9), Some(1.1)).is_none());
        assert_eq!(read_wav(&cut(&take, -0.1, 0.5).unwrap()).unwrap().1.len(), 24000); assert!(cut(&take, 9.0, 1.0).is_none());
    }
    #[test] fn a_quiet_voice_comes_out_as_loud_as_a_draft() {
        let mut take = tone(300.0, 0.0, 5.0);
        for i in 96000..192000 { take[i] += 0.01 * (0.05 * i as f64).sin() * (0.6 + 0.4 * (0.0004 * i as f64).sin()) }
        // The tap on Stop, far louder than the voice.
        for i in 228000..228480 { take[i] += 0.6 * (0.4 * i as f64).sin() }
        let raw = wav(&take, 48000); let Voice { from, to, over } = voice(&raw).unwrap(); let (out, Level { gain_db, peak_db, .. }, bars) = level(&raw, from, to).unwrap();
        let (_, after) = read_wav(&out).unwrap(); let spoken = loudness(&after[96000..192000], 48000).unwrap();
        assert!(out.len() == raw.len() && gain_db > 15.0 && over > 30.0 && (spoken + 18.0).abs() < 0.3, "{gain_db} {over} {spoken}");
        assert!(peak_db <= -1.5 && peak_db > -2.5, "{peak_db}"); assert!(bars.len() == 150 && bars[60..120].iter().any(|bar| *bar > 15) && bars[20] < 3);
        // One gain for all of it: the words are the same wave, only bigger.
        let times = |i: usize| after[i] as f64 / take[i]; assert!((100000..190000).filter(|i| take[*i].abs() > 0.004).all(|i| (times(i) / 10f64.powf(gain_db / 20.0) - 1.0).abs() < 0.001));
        // Too far below to reach it, and one that is already too loud.
        let quiet: Vec<f64> = take[..220000].iter().map(|s| s / 6.0).collect(); assert_eq!(level(&wav(&quiet, 48000), 2.0, 4.0).unwrap().1.gain_db, 36.0);
        let loud: Vec<f64> = take[..220000].iter().map(|s| s * 60.0).collect(); assert!(level(&wav(&loud, 48000), 2.0, 4.0).unwrap().1.gain_db < -5.0);
    }
    #[test] fn problems_are_found() {
        let close = |over| problems(&measure(&wav(&tone(300.0, 0.3, 1.0), 48000)).unwrap(), &Mic::default(), over).len(); assert_eq!([close(Some(18.0)), close(None), close(Some(24.0))], [1, 1, 0]);
        let loud: Vec<f64> = tone(300.0, 1.5, 1.0).iter().map(|s| s.clamp(-1.0, 1.0)).collect();
        assert_eq!(codes(&wav(&loud, 48000), Mic::default()), ["clipped"]);
        assert_eq!(codes(&wav(&tone(300.0, 0.0, 1.0), 48000), Mic::default()), ["silent"]);
        let mut gap = tone(300.0, 0.3, 2.0); gap[20000..20480].fill(0.0); gap[70000..70480].fill(0.0);
        assert_eq!(codes(&wav(&gap, 48000), Mic::default()), ["gaps"]);
        let good = wav(&tone(300.0, 0.3, 1.0), 48000);
        assert_eq!(codes(&good, Mic { sample_rate: Some(16000.0), auto_gain_control: Some(true.into()), lost: 0.4, cut: true, ..Mic::default() }), ["narrow", "processed", "lost", "cut"]);
    }
}
