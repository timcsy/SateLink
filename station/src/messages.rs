// Derived classroom records. Use only the final observation in each direct batch.
use crate::{
    columns::{decode, Batch},
    link::Stream,
};
use serde_json::{json, Value};
fn coordinate(e: i64, width: usize) -> String {
    let units = (e.abs() * 600000 + 5000000) / 10000000;
    format!(
        "{:0width$}{:02}.{:04}",
        units / 600000,
        units % 600000 / 10000,
        units % 10000
    )
}
pub fn gga(v: &[i64]) -> Option<String> {
    let [time, lat, lon, alt, fix, sats, hdop] = *v else {
        return None;
    };
    if time <= 0
        || lat.abs() > 900000000
        || lon.abs() > 1800000000
        || !(1..=8).contains(&fix)
        || sats > 99
    {
        return None;
    }
    let body = format!(
        "GPGGA,{:02}{:02}{:02}.00,{},{},{},{},{fix},{sats:02},{:.1},{:.1},M,,M,,",
        time / 3600 % 24,
        time / 60 % 60,
        time % 60,
        coordinate(lat, 2),
        if lat < 0 { "S" } else { "N" },
        coordinate(lon, 3),
        if lon < 0 { "W" } else { "E" },
        hdop as f64 / 100.,
        alt as f64 / 100.
    );
    Some(format!(
        "${body}*{:02X}\r\n",
        body.bytes().fold(0, |a, b| a ^ b)
    ))
}
fn adc(rows: &Batch, c: &Value) -> Option<String> {
    let mut channels = [const { None }; 7];
    for (_, _, source, v) in rows {
        let i = *source as usize;
        if i >= 7 {
            continue;
        }
        let cal = &c["calibration"][i];
        let x = if c["simulated"] == true {
            *v.first()? as f64 * 0.0025
        } else {
            *v.first()? as f64 * cal[0].as_f64()? + cal[1].as_f64()?
        };
        if !x.is_finite() {
            return None;
        }
        channels[i] = Some(format!("{x:.2}"));
    }
    Some(format!(
        "$ADC,{}\r\n",
        channels.into_iter().collect::<Option<Vec<_>>>()?.join(",")
    ))
}

// Both live presentation and file export follow the same sequence and clock.
#[derive(Default)]
struct Clock {
    flight: Option<u32>,
    seq: Option<u32>,
    prev: Option<u32>,
    elapsed: u64,
}
impl Clock {
    fn advance(&mut self, id: u32, seq: u32, ms: u32) -> Result<bool, &'static str> {
        if *self.flight.get_or_insert(id) != id {
            return Err("請分開不同任務");
        }
        if self
            .seq
            .is_some_and(|n| !(1..0x80000000).contains(&seq.wrapping_sub(n)))
        {
            return Ok(false);
        }
        self.seq = Some(seq);
        let dt = ms.wrapping_sub(*self.prev.get_or_insert(ms));
        if dt < 0x80000000 {
            self.elapsed += dt as u64;
            self.prev = Some(ms);
        }
        Ok(true)
    }
}

fn line(rows: &Batch, q: u8, temp: u8, c: &Value) -> Option<(usize, Option<String>)> {
    let (_, k, s, v) = rows.last()?;
    let i = match k {
        35 if *s == temp => 0,
        64 => 1,
        1 | 32 => 2,
        _ => return None,
    };
    let value = if q & 7 != 1 {
        None
    } else {
        match i {
            0 => Some(format!("$Temp,{:.2}\r\n", *v.first()? as f64 / 100.)),
            1 => adc(rows, c),
            _ => gga(v),
        }
    };
    Some((i, value))
}

fn settings(c: &Value) -> Result<(u64, u8), &'static str> {
    let step = c["interval"]
        .as_u64()
        .filter(|x| matches!(x, 0 | 1 | 2 | 5 | 10 | 30 | 60))
        .ok_or("取樣間隔錯誤")?
        * 1000;
    let temp = c["temp"].as_u64().filter(|x| *x <= 255).ok_or("來源錯誤")? as u8;
    Ok((step, temp))
}

// Process only newly validated frames. The caller owns the cursor, independent
// of the receiver and of other missions. A null line invalidates that slot.
pub fn preview(data: &[u8]) -> Result<Value, &'static str> {
    type Input = (u32, u32, u32, u8, u8, Option<Batch>);
    type State = (Option<u32>, Option<u32>, Option<u32>, u64);
    let (config, (flight, seq, prev, elapsed), frames): (Value, State, Vec<Input>) =
        serde_json::from_slice(data).map_err(|_| "文字轉換輸入錯誤")?;
    let (step, temp) = settings(&config)?;
    if step == 0 {
        return Err("時間窗預覽請指定間隔");
    }
    let mut clock = Clock {
        flight,
        seq,
        prev,
        elapsed,
    };
    let mut updates = vec![];
    for (id, n, ms, k, q, rows) in frames {
        if matches!(k, 112 | 240..=254) {
            continue;
        }
        if !clock.advance(id, n, ms)? || !matches!(k, 32 | 35 | 64 | 226..=228) {
            continue;
        }
        if let Some((slot, value)) = rows.as_ref().and_then(|r| line(r, q, temp, &config)) {
            updates.push((clock.elapsed / step * step, slot, value));
        }
    }
    Ok(json!([
        [clock.flight, clock.seq, clock.prev, clock.elapsed],
        updates
    ]))
}

pub fn render(data: &[u8]) -> Result<Value, &'static str> {
    let pos = data.iter().position(|&b| b == 10).ok_or("缺少設定")?;
    let c: Value = serde_json::from_slice(&data[..pos]).map_err(|_| "設定格式錯誤")?;
    convert(&data[pos + 1..], &c)
}

/// Convert a single SL v1 mission to ASCII messages. The raw field is the
/// CRLF-delimited serial transcript; other fields describe derived exports.
pub fn convert(data: &[u8], c: &Value) -> Result<Value, &'static str> {
    let (step, temp) = settings(c)?;
    let mut reader = Stream::default();
    let mut clock = Clock::default();
    let mut buckets = std::collections::BTreeMap::new();
    let mut skipped = 0;
    let mut adc_missing = false;
    let mut frames = reader.feed(data, true);
    let mut catalog = crate::schema::Catalog::default();
    if let Some(seed) = c.get("schemas") {
        for bytes in
            serde_json::from_value::<Vec<Vec<u8>>>(seed.clone()).map_err(|_| "無效的格式檔")?
        {
            catalog.learn(&bytes)?;
        }
    }
    let (mut custom, mut pending, mut invalid) = (0, 0, 0);
    // Standalone fragments leave the list before expansion. Check mission
    // boundaries first so a different flight cannot seed this capture.
    if let Some(first) = frames.first() {
        if frames.iter().any(|f| f.id != first.id) {
            return Err("請分開不同任務");
        }
    }
    let mut collector = crate::carousel::Collector::default();
    let mut fragments = 0;
    let mut fingerprints = Vec::new();
    frames.retain_mut(|f| {
        if !matches!(f.k, 250..=254) {
            return true;
        }
        let id = if f.k == 250 {
            u64::from(f.seq) | (u64::from(f.ms) << 32)
        } else if f.p.len() >= 29 {
            u64::from_le_bytes(f.p[f.p.len() - 29..][..8].try_into().unwrap())
        } else {
            invalid += 1;
            return false;
        };
        match collector.accept(f) {
            Ok(map) => {
                fragments += 1;
                fingerprints.push(id);
                if let Some(m) = map {
                    if catalog.learn(&m).is_err() {
                        invalid += 1;
                    }
                }
                f.k != 250
            }
            Err(_) => {
                invalid += 1;
                false
            }
        }
    });
    for f in &frames {
        if matches!(f.k, 240 | 244) && (f.q != 1 || catalog.learn(&f.p).is_err()) {
            invalid += 1
        }
    }
    let frames_have_format = frames.iter().any(|f| matches!(f.k, 240 | 244));
    invalid += fingerprints
        .iter()
        .filter(|id| !catalog.check_version(&id.to_le_bytes()))
        .count();
    let versions = fragments
        + frames
            .iter()
            .filter(|f| f.k == 248 && f.q == 1 && f.p.len() == 8)
            .count();
    invalid += frames
        .iter()
        .filter(|f| f.k == 248 && (f.q != 1 || !catalog.check_version(&f.p)))
        .count();
    let mut seen = std::collections::BTreeSet::new();
    let expanded = frames.into_iter().flat_map(|f| {
        let rows = match f.k {
            242 => crate::schema::expand(&f),
            243 | 246 | 247 => catalog.compact(f),
            _ => Ok(vec![f]),
        };
        rows.unwrap_or_else(|_| {
            invalid += 1;
            Vec::new()
        })
    });
    let mut assembly = crate::transcript::Assembly::default();
    let mut binary = std::collections::BTreeMap::new();
    let mut bad_quality = 0;
    for (ordinal, f) in expanded.enumerate() {
        if *clock.flight.get_or_insert(f.id) != f.id {
            return Err("請分開不同任務");
        }
        if f.k == 112 {
            let fixed = clock.seq.take();
            clock.advance(f.id, f.seq, f.ms)?;
            clock.seq = fixed;
            match assembly.accept(&f) {
                Ok(Some(bytes)) => {
                    let key = (clock.elapsed, ordinal + 1);
                    let line = String::from_utf8_lossy(&bytes).into_owned();
                    if line.as_bytes() != bytes {
                        binary.insert(key, bytes);
                    }
                    buckets.insert(key, [None, None, None, Some(line)]);
                    custom += 1;
                }
                Ok(None) => (),
                Err(_) => bad_quality += 1,
            }
            continue;
        }
        if matches!(f.k, 240 | 244 | 245 | 248 | 249) {
            continue;
        }
        if matches!(f.k, 241 | 243) {
            if f.q != 1 {
                bad_quality += 1;
                continue;
            }
            if !seen.insert((f.seq, f.ms)) {
                skipped += 1;
                continue;
            }
            // Custom and fixed packets have independent sequence spaces.
            let fixed = clock.seq.take();
            clock.advance(f.id, f.seq, f.ms)?;
            clock.seq = fixed;
            if f.k == 243 {
                pending += 1;
                continue;
            }
            match catalog.render(&f.p) {
                Ok(Some(line)) => {
                    custom += 1;
                    buckets.insert((clock.elapsed, ordinal + 1), [None, None, None, Some(line)]);
                }
                Ok(None) => pending += 1,
                Err(()) => bad_quality += 1,
            }
            continue;
        }
        if !clock.advance(f.id, f.seq, f.ms)? {
            skipped += 1;
            continue;
        }
        // Optional application profile for canonical sequenced temperatures.
        // Otherwise keep the legacy interval-based temperature export.
        if f.k == 35 && f.p.len() == 3 && f.p[0] == temp && matches!(f.q, 1 | 4) {
            if let Some(prefix) = c["sequence_prefix"].as_str().filter(|s| {
                !s.is_empty()
                    && s.len() <= 24
                    && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
            }) {
                let raw = i16::from_le_bytes([f.p[1], f.p[2]]);
                let val = if f.q == 4 {
                    "NA".to_string()
                } else {
                    format!("{:.2}", raw as f64 / 100.)
                };
                let text = format!("{prefix},{},TEMP,{val}\r\n", f.seq);
                buckets.insert((clock.elapsed, ordinal + 1), [None, None, None, Some(text)]);
                custom += 1;
                continue;
            }
        }
        if !matches!(f.k, 32 | 35 | 64 | 226..=228) {
            continue;
        }
        let Some(rows) = decode(&f) else {
            skipped += 1;
            continue;
        };
        let Some((i, value)) = line(&rows, f.q, temp, c) else {
            continue;
        };
        let lines = buckets
            .entry(if step == 0 {
                (clock.elapsed, ordinal + 1)
            } else {
                (clock.elapsed / step * step, 0)
            })
            .or_insert_with(|| [None, None, None, None]);
        if i == 1 && value.is_none() && f.q & 7 == 1 {
            adc_missing = true;
        }
        lines[i] = value;
        if lines[i].is_none() {
            skipped += 1
        }
    }
    invalid += bad_quality;
    pending += usize::from(assembly.incomplete());
    let mut octets = Vec::<u8>::new();
    let mut raw = String::new();
    let mut gps = String::new();
    let mut timeline = String::from("offset_ms,start,length\r\n");
    let mut part_ends = Vec::<usize>::new();
    let mut parts = vec![];
    let (mut start, mut deadline) = (0, 180000);
    let mut counts = [0; 3];
    for ((t, ordinal), lines) in buckets {
        if lines.iter().all(Option::is_none) {
            continue;
        }
        if t >= deadline {
            if start < raw.len() {
                part_ends.push(octets.len());
                parts.push(raw[start..].to_string());
                start = raw.len()
            }
            deadline += ((t - deadline) / 180000 + 1) * 180000
        }
        let offset = if binary.is_empty() {
            raw.len()
        } else {
            octets.len()
        };
        for (i, line) in lines.iter().enumerate() {
            if let Some(text) = line {
                if i < 3 {
                    counts[i] += 1;
                }
                if !binary.is_empty() {
                    octets.extend(
                        binary
                            .get(&(t, ordinal))
                            .map(Vec::as_slice)
                            .unwrap_or(text.as_bytes()),
                    );
                }
                raw.push_str(text);
                if i == 2 {
                    gps.push_str(
                        &text
                            .split(',')
                            .map(|x| if x.is_empty() { "0" } else { x })
                            .collect::<Vec<_>>()
                            .join(","),
                    )
                }
            }
        }
        let end = if binary.is_empty() {
            raw.len()
        } else {
            octets.len()
        };
        timeline.push_str(&format!("{t},{offset},{}\r\n", end - offset));
        if raw.len() - start >= 512000 {
            part_ends.push(octets.len());
            parts.push(raw[start..].to_string());
            start = raw.len();
            deadline = t + 180000
        }
    }
    if raw.is_empty() && pending == 0 && invalid == 0 && !frames_have_format && versions == 0 {
        return Err("沒有定位、指定溫度或已校正的 ADC");
    }
    if start < raw.len() {
        part_ends.push(octets.len());
        parts.push(raw[start..].to_string())
    }
    Ok(
        json!({"part_ends":part_ends,"octets":octets,"versions":versions,"schemas":catalog.export(),"custom":custom,"pending":pending,"invalid":invalid,"raw":raw,"gps":gps,"timeline":timeline,"parts":parts,"counts":counts,"skipped":skipped,"adc_missing":adc_missing,"errors":reader.errors}),
    )
}
