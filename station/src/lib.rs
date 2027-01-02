mod carousel;
pub mod columns;
mod fec;
pub mod link;
pub mod messages;
pub mod transcript;
mod schema;
pub mod text;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write;
fn u16at(x: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([x[i], x[i + 1]])
}
fn u32at(x: &[u8], i: usize) -> u32 {
    u32::from_le_bytes(x[i..i + 4].try_into().unwrap())
}
#[derive(Clone)]
pub struct Frame {
    pub k: u8,
    pub q: u8,
    pub id: u32,
    pub seq: u32,
    pub ms: u32,
    pub p: Vec<u8>,
    pub raw: Vec<u8>,
}
pub fn parse(x: &[u8]) -> Option<Frame> {
    if x.len() < 21 || !x.starts_with(b"SL\x01") || x.len() != 21 + u16at(x, 17) as usize {
        return None;
    }
    let crc = link::crc(&x[2..x.len() - 2]);
    if crc != u16at(x, x.len() - 2) {
        return None;
    }
    Some(Frame {
        k: x[3],
        q: x[4],
        id: u32at(x, 5),
        seq: u32at(x, 9),
        ms: u32at(x, 13),
        p: x[19..x.len() - 2].to_vec(),
        raw: x.to_vec(),
    })
}
fn compact(id: u32, p: &[u8]) -> Option<Frame> {
    let mut x = b"SL\x01\xe4\x01".to_vec();
    x.extend(id.to_le_bytes());
    x.extend(p);
    parse(&x)
}
fn copied(f: &Frame) -> Option<Frame> {
    let (&kind, b) = f.p.split_first()?;
    if f.q != 1 || !(1..=4).contains(&kind) {
        return None;
    }
    let g = if kind == 4 {
        compact(f.id, b)?
    } else {
        parse(b)?
    };
    if g.id != f.id
        || (kind == 2 && g.k != 228)
        || g.k == 229
        || (kind >= 3
            && ((g.k != 32 && !(g.k == 228 && g.p.first() == Some(&1)))
                || f.ms.wrapping_sub(g.ms) > 1000))
    {
        return None;
    }
    Some(g)
}
fn packets(f: &Frame, groups: &mut BTreeMap<(u32, u8, u32), fec::Group>) -> Option<Vec<Frame>> {
    match f.k {
        229 => Some(vec![copied(f)?]),
        236..=238 => {
            if f.p.len() < 6 {
                return None;
            }
            let id = u32at(&f.p, 0) & if f.k == 236 { u32::MAX } else { 0xffffff };
            let key = (f.id, f.k, id);
            if groups.len() >= 256 && !groups.contains_key(&key) {
                return None;
            }
            groups.entry(key).or_default().add(f)
        }
        _ => Some(vec![f.clone()]),
    }
}
// A single capture is a session. No extrapolation or wall-clock substitution.
pub fn decode(data: &[u8]) -> String {
    process(data, |_, _, _| {})
}
pub fn process(data: &[u8], mut record: impl FnMut(&Frame, &Frame, bool)) -> String {
    let mut index = BTreeMap::new();
    let mut order = vec![];
    let mut skipped = 0;
    let mut bad = 0;
    let mut unknown = 0;
    let mut messages = 0;
    let mut s = data;
    while !s.is_empty() {
        if s.len() >= 21 && s.starts_with(b"SL\x01") {
            let n = 21 + u16at(s, 17) as usize;
            if n <= 4096 {
                if let Some(f) = s.get(..n).and_then(parse) {
                    if matches!(f.k, 112 | 240..=254) {
                        messages += 1;
                        s = &s[n..];
                        continue;
                    }
                    let key = (f.id, f.seq);
                    if let Some(old) = index.get(&key) {
                        let old: &Frame = old;
                        if old.raw != f.raw {
                            bad += 1
                        }
                    } else {
                        order.push(key);
                        index.insert(key, f);
                    }
                    s = &s[n..];
                    continue;
                }
            }
        }
        skipped += 1;
        s = &s[1..];
    }
    let direct = order.len();
    for i in 0..direct {
        let f = &index[&order[i]];
        if f.k == 230 {
            if let Some(g) = fec::parity(f, &index) {
                let key = (g.id, g.seq);
                order.push(key);
                index.insert(key, g);
            }
        }
    }
    let mut groups = BTreeMap::new();
    let mut seen = BTreeSet::new();
    let mut origins = BTreeMap::new();
    let mut rows = vec![];
    let mut events = BTreeSet::new();
    for (i, key) in order.iter().enumerate() {
        let f = &index[key];
        if f.k == 239 {
            if f.q == 1
                && f.p.len() == 5
                && matches!(f.p[0], 1..=3)
                && f.ms.wrapping_sub(u32at(&f.p, 1)) < 0x80000000
            {
                events.insert((f.id, u32at(&f.p, 1), f.p[0]));
            } else {
                bad += 1
            }
            continue;
        }
        if matches!(f.k, 230..=233) {
            continue;
        }
        let Some(frames) = packets(f, &mut groups) else {
            bad += 1;
            continue;
        };
        for g in frames {
            if !matches!(g.k,16|32..=35|48|49|64 | 226..=228 | 234 | 235) {
                unknown += 1;
                continue;
            }
            let Some(batch) = columns::decode(&g) else {
                bad += 1;
                continue;
            };
            if !seen.insert((
                g.id,
                g.ms,
                g.q,
                if g.k >= 234 { 228 } else { g.k },
                g.p.clone(),
            )) {
                continue;
            }
            record(f, &g, i >= direct);
            let origin = *origins.entry(g.id).or_insert(g.ms);
            for (t, k, src, v) in batch {
                rows.push((g.id, t.wrapping_sub(origin) as i32, k, src, t, g.q, v));
            }
        }
    }
    rows.sort();
    let mut out = format!(
        "#status,{},{skipped},{bad},{unknown},{}\n",
        direct + messages,
        order.len() - direct
    );
    for (id, t, k) in events {
        writeln!(out, "#event,{id},{t},{k}").unwrap()
    }
    out.push_str("flight,ms,channel,source,flags,v1,v2,v3,v4,v5,v6,v7,v8,v9\n");
    for (id, _, k, src, t, q, v) in rows {
        write!(out, "{id},{t},{k},{src},{q}").unwrap();
        for i in 0..9 {
            out.push(',');
            if let Some(x) = v.get(i) {
                write!(out, "{x}").unwrap()
            }
        }
        out.push('\n');
    }
    out
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use std::cell::RefCell;
    thread_local! {static IN:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};static OUT:RefCell<String>=const{RefCell::new(String::new())};}
    #[no_mangle]
    pub extern "C" fn input(n: usize) -> *mut u8 {
        IN.with_borrow_mut(|v| {
            v.resize(n, 0);
            v.as_mut_ptr()
        })
    }
    #[no_mangle]
    pub extern "C" fn run(text: u32) -> *const u8 {
        OUT.with_borrow_mut(|v| {
            *v = IN.with_borrow(|x| {
                if text != 0 {
                    super::text::decode(x)
                } else {
                    super::decode(x)
                }
            });
            v.as_ptr()
        })
    }
    #[no_mangle]
    pub extern "C" fn messages() -> *const u8 {
        OUT.with_borrow_mut(|v| {
            *v = IN.with_borrow(|x| {
                super::messages::render(x)
                    .unwrap_or_else(|e| serde_json::json!({"error":e}))
                    .to_string()
            });
            v.as_ptr()
        })
    }
    thread_local! { static LINK:RefCell<super::Receiver>=RefCell::new(super::Receiver::default()); }
    #[no_mangle]
    pub extern "C" fn link_seed() -> bool {
        LINK.with_borrow_mut(|link| IN.with_borrow(|x| link.feedback.seed(x)))
    }
    #[no_mangle]
    pub extern "C" fn link_exchange(now: u32, reset: u32) -> *const u8 {
        thread_local! {

        static BYTES:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};
        }
        BYTES.with_borrow_mut(|b| {
            *b = LINK.with_borrow_mut(|link| {
                if reset != 0 {
                    *link = super::Receiver::default();
                }
                IN.with_borrow(|x| link.update(x, now as u64))
            });
            let n = b.len() as u32;
            b.splice(..0, n.to_le_bytes());
            b.as_ptr()
        })
    }
    #[no_mangle]
    pub extern "C" fn size() -> usize {
        OUT.with_borrow(|v| v.len())
    }
}
#[test]
fn garbage() {
    assert!(decode(b"SL\x01").starts_with("#status,0,3,0,0,0"))
}

// A receiver owns one independent link per transport. No clock or I/O assumptions.
#[derive(Default)]
pub struct Receiver {
    pub stream: link::Stream,
    pub feedback: link::Feedback,
}
impl Receiver {
    pub fn update(&mut self, chunk: &[u8], now: u64) -> Vec<u8> {
        for f in self.stream.feed(chunk, false) {
            self.feedback.observe(&f)
        }
        self.feedback.report(now)
    }
}
