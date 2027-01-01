// SL v1 equations. The coefficient prefix and padded wire suffix undergo
// identical GF(256) operations. Emit only solved, CRC-checked observations.
use super::*;
const W: usize = 192;
const N: usize = W + 119;
fn mul(mut a: u8, mut b: u8) -> u8 {
    let mut x = 0;
    while b > 0 {
        if b & 1 != 0 {
            x ^= a
        }
        a = (a << 1) ^ if a >= 128 { 29 } else { 0 };
        b >>= 1
    }
    x
}
fn eliminate(x: &mut [u8], y: &[u8], a: u8) {
    if a != 0 {
        for (v, w) in x.iter_mut().zip(y) {
            *v ^= mul(a, *w)
        }
    }
}
#[derive(Default)]
pub struct Group {
    rows: BTreeMap<usize, Vec<u8>>,
    sent: BTreeSet<usize>,
    extent: usize,
    minimum: usize,
}
impl Group {
    pub fn add(&mut self, f: &Frame) -> Option<Vec<Frame>> {
        let p = &f.p;
        if f.q != 1 || !(18..=125).contains(&p.len()) {
            return None;
        }
        let fixed = f.k == 236;
        let pair = f.k == 238 && p[4] & 64 != 0;
        let cnt = p[5] as usize;
        let base = if pair { p[4] ^ 64 } else { p[4] };
        if pair && (cnt == 0 || base & 1 != 0 || p.len() % 2 != 0 || p.len() < 30) {
            return None;
        }
        let size = (p.len() - 6) / if pair { 2 } else { 1 };
        let mut out = vec![];
        for (j, body) in p[6..].chunks(size).enumerate() {
            let row = base + j as u8;
            let start = if fixed { row } else { p[3] } as usize;
            let mut x = vec![0; N];
            x[W..W + size].copy_from_slice(body);
            let local = f.k == 238 && cnt > 0 && row < 128;
            if cnt == 0 {
                if start >= if fixed { 16 } else { W } || (!fixed && row != 0) {
                    return None;
                }
                x[start] = 1;
                self.minimum = self.minimum.max(start + 1);
            } else {
                let mut stride = 1;
                if local {
                    if cnt > 8
                        || start % 8 != 0
                        || start + cnt > W
                        || !matches!(row,0..=2|4..=17|20|21)
                    {
                        return None;
                    }
                    self.minimum = self.minimum.max(start + cnt);
                } else {
                    if cnt > W
                        || (fixed && cnt > 16)
                        || (!fixed && start >= cnt)
                        || (f.k == 238 && (start % 16 != 0 || !(128..=131).contains(&row)))
                        || (self.extent != 0 && cnt != self.extent)
                        || cnt < self.minimum
                    {
                        return None;
                    }
                    self.extent = cnt;
                    stride = cnt.div_ceil(16);
                    while gcd(cnt, stride) != 1 {
                        stride += 1
                    }
                }
                let seed = if f.k == 238 { row & 127 } else { row };
                let mut state = (seed as u32 + 1).wrapping_mul(2654435761);
                for i in 0..cnt.min(16) {
                    state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                    let pos = if local {
                        start + i
                    } else if fixed {
                        i
                    } else {
                        ((start + i) * stride) % cnt
                    };
                    x[pos] = ((state >> 24) as u8).max(1);
                }
            }
            if self.extent != 0 && self.minimum > self.extent {
                return None;
            }
            for (&i, y) in &self.rows {
                let a = x[i];
                eliminate(&mut x, y, a)
            }
            let Some(i) = x[..W].iter().position(|&v| v != 0) else {
                if x[W..].iter().any(|&v| v != 0) {
                    return None;
                }
                continue;
            };
            let inv = (1..=255).find(|&a| mul(a, x[i]) == 1)?;
            for v in &mut x {
                *v = mul(*v, inv)
            }
            for y in self.rows.values_mut() {
                let a = y[i];
                eliminate(y, &x, a)
            }
            self.rows.insert(i, x);
            for (&idx, y) in &self.rows {
                if !self.sent.contains(&idx) && y[..W].iter().filter(|&&v| v != 0).count() == 1 {
                    let n = 12 + u16at(y, W + 8) as usize;
                    if n > 119 || y[W + n..].iter().any(|&v| v != 0) {
                        return None;
                    }
                    let orig = compact(f.id, &y[W..W + n])?;
                    if !matches!(orig.p.first(), Some(4 | 5)) {
                        return None;
                    }
                    self.sent.insert(idx);
                    out.push(orig)
                }
            }
        }
        Some(out)
    }
}
fn gcd(a: usize, b: usize) -> usize {
    if b == 0 {
        a
    } else {
        gcd(b, a % b)
    }
}

pub fn parity(f: &Frame, index: &BTreeMap<(u32, u32), Frame>) -> Option<Frame> {
    let (&count, body) = f.p.split_first()?;
    if f.q != 1 || !matches!(count, 6 | 10 | 12) || !(21..=150).contains(&body.len()) {
        return None;
    }
    let mut x = body.to_vec();
    let mut missing = None;
    for i in 1..=count {
        let seq = f.seq.wrapping_sub(i as u32);
        if let Some(packet) = index.get(&(f.id, seq)) {
            if packet.raw.len() > x.len() || packet.k == 230 {
                return None;
            }
            for (a, b) in x.iter_mut().zip(&packet.raw) {
                *a ^= b
            }
        } else if missing.replace(seq).is_some() {
            return None;
        }
    }
    let n = 21 + u16at(&x, 17) as usize;
    if x.get(n..)?.iter().any(|&v| v != 0) {
        return None;
    }
    let orig = parse(&x[..n])?;
    (orig.id == f.id && orig.seq == missing? && orig.k != 230).then_some(orig)
}
