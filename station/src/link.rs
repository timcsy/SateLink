use super::*;
use std::collections::VecDeque;
pub fn crc(data: &[u8]) -> u16 {
    let mut v = 65535u16;
    for &b in data {
        v ^= (b as u16) << 8;
        for _ in 0..8 {
            v = (v << 1) ^ if v & 32768 != 0 { 4129 } else { 0 }
        }
    }
    v
}
pub fn wire(k: u8, q: u8, id: u32, seq: u32, ms: u32, p: &[u8]) -> Vec<u8> {
    assert!(p.len() <= 4075);
    let mut x = vec![83, 76, 1, k, q];
    for a in [id, seq, ms] {
        x.extend(a.to_le_bytes())
    }
    x.extend((p.len() as u16).to_le_bytes());
    x.extend(p);
    x.extend(crc(&x[2..]).to_le_bytes());
    x
}
#[derive(Default)]
pub struct Stream {
    tail: Vec<u8>,
    pub errors: [usize; 5],
}
impl Stream {
    pub fn feed(&mut self, x: &[u8], end: bool) -> Vec<Frame> {
        self.tail.extend(x);
        let mut out = vec![];
        let mut i = 0;
        while i < self.tail.len() {
            let s = &self.tail[i..];
            if s[0] != 83 || s.len() > 1 && s[1] != 76 {
                self.errors[0] += 1;
                i += 1;
                continue;
            }
            if s.len() < 19 {
                if end {
                    self.errors[4] += 1;
                    i += s.len()
                }
                break;
            }
            let n = 21 + u16at(s, 17) as usize;
            if s[2] != 1 {
                self.errors[1] += 1
            } else if n > 4096 {
                self.errors[2] += 1
            } else if s.len() < n {
                if !end {
                    break;
                }
                self.errors[4] += 1
            } else if let Some(f) = parse(&s[..n]) {
                out.push(f);
                i += n;
                continue;
            } else {
                self.errors[3] += 1
            }
            i += 1
        }
        self.tail.drain(..i);
        out
    }
}
type Key = (u32, u8, u8, u16);
struct Page {
    id: u32,
    page: u32,
    keys: Vec<Key>,
    last: Option<u64>,
    prior: u32,
    start: u64,
}
#[derive(Default)]
pub struct Feedback {
    carousel: crate::carousel::Collector,
    acknowledgments: Vec<u8>,
    // Only recent bindings, never an unbounded list of radio-supplied IDs.
    known: BTreeMap<u32, u64>,
    missing: BTreeMap<u32, (u32, u32)>,
    last_request: BTreeMap<u32, (u64, u64)>,
    rate_needed: bool,
    flight: Option<u32>,
    start: Option<u64>,
    total: u64,
    seq: u32,
    select: u32,
    seen: BTreeSet<(u32, Key)>,
    history: VecDeque<(u32, Key)>,
    pages: VecDeque<Page>,
    index: BTreeMap<(u32, u32), Frame>,
    order: VecDeque<(u32, u32)>,
    groups: BTreeMap<(u32, u8, u32), fec::Group>,
    pub expired: u32,
    pub repaired: u32,
}
impl Feedback {
    fn content(&mut self, f: &Frame) {
        if f.k == 232 {
            let p = &f.p;
            if f.q != 1 || p.len() < 15 || p[0] > 20 || p.len() != 9 + p[0] as usize * 6 {
                return;
            }
            let page = u32at(p, 1);
            let start = u32at(p, 5);
            let mut keys = vec![];
            for d in p[9..].chunks(6) {
                let dt = u16at(d, 0);
                if dt > 24000 || !matches!(d[2],1..=5|128..=255) {
                    return;
                }
                keys.push((start.wrapping_add(dt as u32), d[2], d[3], u16at(d, 4)))
            }
            if let Some(old) = self
                .pages
                .iter_mut()
                .find(|x| x.id == f.id && x.page == page)
            {
                if old.keys == keys {
                    old.last = None
                }
                return;
            }
            if self.pages.len() == 16 {
                self.pages.pop_front();
            }
            self.pages.push_back(Page {
                id: f.id,
                page,
                keys,
                last: None,
                prior: 0,
                start: 0,
            });
            return;
        }
        if let Some(batch) = packets(f, &mut self.groups) {
            for g in batch {
                if matches!(g.k, 228 | 234 | 235) && columns::decode(&g).is_some() {
                    let mut x = g.p;
                    x.push(g.q);
                    let k = (g.id, (g.ms, x[0], x[1], crc(&x)));
                    if self.seen.insert(k) {
                        self.history.push_back(k);
                        if self.history.len() > 32768 {
                            self.seen.remove(&self.history.pop_front().unwrap());
                        }
                    }
                }
            }
        }
    }
    pub fn seed(&mut self, desc: &[u8]) -> bool {
        if crate::schema::Catalog::default().learn(desc).is_err() {
            return false;
        }
        let short = u32at(desc, 0);
        if self.known.len() >= 256 {
            self.known.clear();
        }
        self.known
            .insert(short, u64::from_le_bytes(desc[..8].try_into().unwrap()));
        self.missing.remove(&short);
        self.last_request.remove(&short);
        true
    }
    pub fn observe(&mut self, f: &Frame) {
        if self.flight != Some(f.id) {
            if self.flight.is_some() {
                self.known.clear();
                self.carousel = Default::default();
            }
            self.flight = Some(f.id);
            self.missing.clear();
            self.last_request.clear();
            self.rate_needed = false;
            self.total = 0
        }
        self.total += f.raw.len() as u64;
        let mut inner;
        let f = if matches!(f.k, 250..=254) {
            inner = f.clone();
            match self.carousel.accept(&mut inner) {
                Ok(Some(map)) => {
                    self.seed(&map);
                }
                Ok(None) => {}
                Err(_) => return,
            }
            if inner.k == 250 {
                return;
            }
            &inner
        } else {
            f
        };
        // The Auto Schema transmitter has no rate-control loop. Preserve
        // E7 reports as soon as any other traffic uses the link.
        if f.k == 112 { return; }
        if !matches!(f.k, 242 | 244..=249) {
            self.rate_needed = true;
        }
        if f.q == 1
            && ((f.k == 248 && f.p.len() == 8)
                || (f.k == 246 && f.p.len() >= 8)
                || (f.k == 247 && (5..=68).contains(&f.p.len())))
        {
            let short = u32at(&f.p, 0);
            let unknown = match self.known.get(&short) {
                Some(id) => f.k == 248 && id.to_le_bytes() != f.p[..8],
                None => true,
            };
            if unknown && self.missing.len() < 16 {
                self.missing.insert(short, (f.seq, f.ms));
            }
        }
        if f.k == 244 && f.q == 1 && self.seed(&f.p) {
            let ack = wire(245, 1, f.id, f.seq, f.ms, &f.p[..8]);
            if self.acknowledgments.len() < 29 * 16
                && !self.acknowledgments.chunks_exact(29).any(|a| a == ack)
            {
                self.acknowledgments.extend(ack);
            }
        }
        if matches!(f.k, 240..=249) {
            return;
        }
        let k = (f.id, f.seq);
        if self.index.contains_key(&k) {
            return;
        }
        self.order.push_back(k);
        self.index.insert(k, f.clone());
        if f.k != 230 {
            self.content(f)
        }
        for j in 0..=12 {
            if let Some(p) = self.index.get(&(f.id, f.seq.wrapping_add(j))) {
                if p.k == 230 {
                    if let Some(g) = fec::parity(p, &self.index) {
                        self.content(&g);
                        self.repaired += 1;
                        self.order.push_back((g.id, g.seq));
                        self.index.insert((g.id, g.seq), g);
                    }
                }
            }
        }
        while self.order.len() > 128 {
            self.index.remove(&self.order.pop_front().unwrap());
        }
    }
    pub fn counts(&self) -> [u32; 5] {
        [
            self.pages.len() as u32,
            self.pages
                .iter()
                .map(|p| {
                    p.keys
                        .iter()
                        .filter(|&&k| !self.seen.contains(&(p.id, k)))
                        .count() as u32
                })
                .sum(),
            self.select,
            self.expired,
            self.repaired,
        ]
    }
    pub fn report(&mut self, now: u64) -> Vec<u8> {
        let mut out = std::mem::take(&mut self.acknowledgments);
        let dt = now.saturating_sub(*self.start.get_or_insert(now));
        if let Some(id) = self.flight {
            // A request is triggered by a new unknown packet, never a timer
            // alone. Coalesce bursts and stop immediately on receiving a map.
            for (short, (seq, ms)) in std::mem::take(&mut self.missing) {
                let delay = if let Some(&(last, interval)) = self.last_request.get(&short) {
                    if now.saturating_sub(last) < interval {
                        continue;
                    }
                    (interval * 2).min(30000)
                } else {
                    1000
                };
                if self.last_request.len() >= 256 {
                    self.last_request.clear();
                }
                self.last_request.insert(short, (now, delay));
                out.extend(wire(249, 1, id, seq, ms, &u64::from(short).to_le_bytes()));
            }
            if self.rate_needed && dt >= 2000 {
                let speed = (self.total * 1000 / dt).min(65535) as u16;
                self.seq = self.seq.wrapping_add(1);
                out.extend(wire(231, 1, id, self.seq, now as u32, &speed.to_le_bytes()));
                self.total = 0;
                self.start = Some(now);
            }
        }
        self.pages.retain_mut(|p| {
            let mut mask = 0u32;
            for (i, &key) in p.keys.iter().enumerate() {
                if !self.seen.contains(&(p.id, key)) {
                    mask |= 1 << i
                }
            }
            if let Some(last) = p.last {
                let elapsed = now.saturating_sub(last);
                if elapsed > 8000 || now.saturating_sub(p.start) > 180000 {
                    self.expired += 1;
                    return false;
                }
                if mask != 0 && elapsed < if p.prior == mask { 2000 } else { 1500 } {
                    return true;
                }
            } else {
                p.start = now
            }
            self.select = self.select.wrapping_add(1);
            out.extend(wire(
                233,
                1,
                p.id,
                self.select,
                now as u32,
                &[p.page.to_le_bytes(), mask.to_le_bytes()].concat(),
            ));
            p.last = Some(now);
            p.prior = mask;
            mask != 0
        });
        out
    }
}

// Separate sequence space for replay. The original wire archive is never modified.
pub fn history(data: &[u8]) -> Vec<(Frame, u32, &'static str)> {
    let mut records = vec![];
    let mut origins = BTreeMap::new();
    process(data, |outer, g, repair| {
        let mut f = g.clone();
        let via = if repair {
            "fec"
        } else {
            match outer.k {
                229 => "copy",
                234 => "arq",
                235 => "simplex",
                236..=238 => {
                    if outer.p[5] == 0 {
                        "systematic"
                    } else {
                        "fountain"
                    }
                }
                _ => "live",
            }
        };
        if matches!(f.k, 234 | 235) {
            f.k = 228
        }
        origins.entry(f.id).or_insert(f.ms);
        records.push((f, outer.seq, via));
    });
    records.sort_by_key(|(f, ..)| (f.id, f.ms.wrapping_sub(origins[&f.id]) as i32));
    records
}
pub fn reconstructed(data: &[u8]) -> Vec<u8> {
    let mut out = vec![];
    let mut seq = BTreeMap::new();
    for (f, _, _) in history(data) {
        let n = seq.entry(f.id).or_insert(0);
        out.extend(wire(f.k, f.q, f.id, *n, f.ms, &f.p));
        *n += 1
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fragmented_and_late() {
        let body = [128, 7, 1, 16, 0, 0, 32, 1, 2, 3, 4];
        let data = wire(228, 1, 9, 2, 100, &body);
        let mut key = body.to_vec();
        key.push(1);
        let mut p = vec![1];
        p.extend(42u32.to_le_bytes());
        p.extend(100u32.to_le_bytes());
        p.extend([0, 0, 128, 7]);
        p.extend(crc(&key).to_le_bytes());
        let mut s = Stream::default();
        let mut a = Feedback::default();
        for chunk in wire(232, 1, 9, 1, 101, &p).chunks(3) {
            for f in s.feed(chunk, false) {
                a.observe(&f)
            }
        }
        assert_eq!(u32at(&a.report(0), 23), 1);
        assert!(a.report(1499).is_empty());
        a.observe(&parse(&data).unwrap());
        assert_eq!(u32at(&a.report(1500), 23), 0);
        assert_eq!(parse(&a.report(2000)).unwrap().k, 231);
        assert_eq!(a.counts()[0], 0);
        a.observe(&parse(&wire(232, 1, 8, 1, 101, &p)).unwrap());
        a.report(2200);
        a.report(11000);
        assert_eq!(a.expired, 1)
    }
    #[test]
    fn replay() {
        let data = &wire(32, 1, 2, 1, 400, &[0; 20]);
        let rows = |x: &[u8]| {
            decode(x)
                .lines()
                .filter(|l| !l.starts_with('#'))
                .collect::<Vec<_>>()
                .join("\n")
        };
        assert_eq!(rows(data), rows(&reconstructed(data)));
    }
}

#[test]
fn fast_fix_direct_and_stale() {
    let gps = wire(32, 1, 2, 1, 400, &[0; 20]);
    let mut copy = vec![3];
    copy.extend(gps);
    assert_eq!(history(&wire(229, 1, 2, 2, 1400, &copy)).len(), 1);
    assert_eq!(history(&wire(229, 1, 2, 2, 1401, &copy)).len(), 0)
}
