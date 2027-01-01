use super::*;
struct Bits<'a>(&'a [u8], usize);
impl Bits<'_> {
    fn take(&mut self, n: usize) -> Option<i64> {
        let mut x = 0;
        for i in 0..n {
            x |= (((self.0.get(self.1 / 8)? >> (self.1 % 8)) & 1) as i64) << i;
            self.1 += 1
        }
        Some(x)
    }
    fn align(&mut self) -> Option<()> {
        (self.take((8 - self.1 % 8) % 8)? == 0).then_some(())
    }
}
fn signed(x: i64, w: usize) -> i64 {
    let bit = 1i64 << (w - 1);
    (x ^ bit) - bit
}
fn delta(x: i64) -> i64 {
    (x >> 1) ^ -(x & 1)
}
pub type Batch = Vec<(u32, u8, u8, Vec<i64>)>;
pub fn decode(f: &Frame) -> Option<Batch> {
    let p = &f.p;
    match f.k {
        32 if p.len() == 20 => {
            return Some(vec![(
                f.ms,
                32,
                0,
                vec![
                    u32at(p, 0) as i64,
                    u32at(p, 4) as i32 as i64,
                    u32at(p, 8) as i32 as i64,
                    u32at(p, 12) as i32 as i64,
                    p[16] as i64,
                    p[17] as i64,
                    u16at(p, 18) as i64,
                ],
            )])
        }
        33 if p.len() == 3 => return Some(vec![(f.ms, 33, p[0], vec![u16at(p, 1) as i64])]),
        34 if p.len() == 5 => return Some(vec![(f.ms, 34, p[0], vec![u32at(p, 1) as i64])]),
        16 | 48 | 49 | 64 => {
            let size = match f.k {
                16 => 12,
                48 => 24,
                49 => 10,
                _ => 5,
            };
            let start = if f.k == 49 { 2 } else { 1 };
            if *p.first()? == 0 || p.len() != start + size * p[0] as usize {
                return None;
            }
            let mut batch = vec![];
            for r in p[start..].chunks(size) {
                let src = if f.k == 49 { p[1] } else { r[0] };
                let dt = u16at(r, if f.k == 49 { 0 } else { 1 });
                let v = match f.k {
                    16 => vec![
                        u16at(r, 4) as i64,
                        u16at(r, 6) as i64,
                        u16at(r, 8) as i64,
                        u16at(r, 10) as i64,
                        r[3] as i64,
                    ],
                    49 => (0..4).map(|i| u16at(r, 2 + 2 * i) as i16 as i64).collect(),
                    48 => (0..6)
                        .map(|i| u16at(r, 3 + 2 * i) as i16 as i64)
                        .chain(
                            r[15..]
                                .chunks(3)
                                .map(|a| signed(u16at(a, 0) as i64 + ((a[2] as i64) << 16), 24)),
                        )
                        .collect(),
                    _ => vec![u16at(r, 3) as i64],
                };
                batch.push((f.ms.wrapping_add(dt as u32), f.k, src, v))
            }
            return Some(batch);
        }
        35 if p.len() == 3 => return Some(vec![(f.ms, 35, p[0], vec![u16at(p, 1) as i16 as i64])]),
        226 | 227 => return temperatures(f),
        228 | 234 | 235 => {}
        _ => return None,
    }
    let mut bits = Bits(p.get(3..)?, 0);
    let fields: &[i8] = match p[0] {
        1 => &[32, -32, -32, -32, 8, 8, 16],
        2 => &[-32],
        3 => &[32],
        4 | 5 => &[-16, -16, -16],
        128..=255 => &[-32],
        _ => return None,
    };
    let n = p[2] as usize;
    if !(1..=24).contains(&n) {
        return None;
    }
    let mut rows = vec![vec![]; n];
    for &field in [16].iter().chain(fields) {
        let width = field.unsigned_abs() as usize;
        let w = bits.take(6)? as usize;
        let mode = bits.take(2)? as usize;
        if mode >= n.min(3) || (if mode == 0 { w != width } else { w >= width }) {
            return None;
        }
        let (mut a, mut b) = (0i64, 0i64);
        for (i, row) in rows.iter_mut().enumerate() {
            let x = bits.take(if i < mode { width } else { w })?;
            let v = if mode > 0 && i >= mode {
                let y = (b + delta(x) + if mode == 2 { b - a } else { 0 }) as u32;
                if field < 0 {
                    y as i32 as i64
                } else {
                    y as i64
                }
            } else if field < 0 {
                signed(x, width)
            } else {
                x
            };
            if (field < 0 && signed(v & ((1 << width) - 1), width) != v)
                || (field > 0 && v >= 1 << width)
            {
                return None;
            }
            row.push(v);
            a = b;
            b = v;
        }
        bits.align()?;
    }
    if bits.1 != bits.0.len() * 8 || rows[0][0] != 0 || rows.windows(2).any(|w| w[0][0] > w[1][0]) {
        return None;
    }
    let base = f.ms.wrapping_sub(rows.last()?[0] as u32);
    Some(
        rows.into_iter()
            .map(|r| (base.wrapping_add(r[0] as u32), p[0], p[1], r[1..].to_vec()))
            .collect(),
    )
}
fn temperatures(f: &Frame) -> Option<Batch> {
    let p = &f.p;
    let n = *p.get(1)? as usize;
    if !(2..=32).contains(&n) || !(18..=20).contains(&p[0]) {
        return None;
    }
    let mut bits = Bits(p.get(3..)?, 0);
    let mode = p[2];
    let mut ts = vec![0];
    let mut vs = vec![];
    if f.k == 226 {
        if mode > 1 {
            return None;
        }
        vs.push(signed(bits.take(16)?, 16));
        for i in 1..n {
            ts.push(ts[i - 1] + bits.take(16)?);
            vs.push(if mode == 1 {
                vs[i - 1] + signed(bits.take(8)?, 8)
            } else {
                signed(bits.take(16)?, 16)
            })
        }
    } else {
        let tw = bits.take(8)? as usize;
        let vw = bits.take(8)? as usize;
        let dt = bits.take(16)?;
        if tw > 16
            || mode > 2
            || mode as usize >= n
            || vw > 16 + mode as usize
            || mode == 0 && vw != 16
        {
            return None;
        }
        for _ in 0..mode.max(1) {
            vs.push(signed(bits.take(16)?, 16))
        }
        for i in 1..n {
            ts.push(ts[i - 1] + dt + bits.take(tw)?)
        }
        for i in vs.len()..n {
            let x = bits.take(vw)?;
            vs.push(match mode {
                0 => signed(x, 16),
                1 => vs[i - 1] + delta(x),
                _ => 2 * vs[i - 1] - vs[i - 2] + delta(x),
            })
        }
    }
    bits.align()?;
    if bits.1 != bits.0.len() * 8
        || ts[n - 1] > 65535
        || vs.iter().any(|&x| i16::try_from(x).is_err())
    {
        return None;
    }
    let start = f.ms.wrapping_sub(ts[n - 1] as u32);
    Some(
        ts.into_iter()
            .zip(vs)
            .map(|(t, x)| (start.wrapping_add(t as u32), 35, p[0], vec![x]))
            .collect(),
    )
}
