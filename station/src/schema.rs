// Descriptors are data only. Never evaluate format strings from the radio.
use std::collections::BTreeMap;
#[derive(Default)]
pub struct Catalog {
    descriptors: BTreeMap<u64, Vec<u8>>,
    aliases: BTreeMap<(u8, [u8; 3]), Option<u64>>,
}
// A one-byte ID is only meaningful together with its format guard.
// Use the same binding for live announcements, saved maps and legacy 243.
fn binding(bytes: &[u8]) -> (u8, [u8; 3]) {
    (bytes[0], [bytes[1], bytes[2], bytes[3]])
}
fn split(p: &[u8]) -> Option<(u64, &[u8])> {
    Some((u64::from_le_bytes(p.get(..8)?.try_into().ok()?), &p[8..]))
}
impl Catalog {
    pub fn learn(&mut self, p: &[u8]) -> Result<(), &'static str> {
        let err = "無效的訊息格式";
        let (id, d) = split(p).ok_or(err)?;
        // V2 stores exact line endings and tabs, including multi-line bursts.
        let exact = d.first() == Some(&2) && d.last() == Some(&10);
        if !(exact || d.starts_with(&[1, b'$']))
            || d.len() > 80
            || !d.iter().any(|x| *x >= 128)
            || !d[1..]
                .iter()
                .all(|x| matches!(x,32..=126|128..=137) || (exact && matches!(x, 9 | 10 | 13)))
            || d.iter().fold(14695981039346656037u64, |h, b| {
                (h ^ *b as u64).wrapping_mul(1099511628211)
            }) != id
        {
            return Err(err);
        }
        if self.descriptors.get(&id).is_some_and(|old| old != d) {
            return Err("訊息格式識別碼衝突");
        }
        self.aliases
            .entry(binding(p))
            .and_modify(|key| {
                if *key != Some(id) {
                    *key = None;
                }
            })
            .or_insert(Some(id));
        self.descriptors.insert(id, d.to_vec());
        Ok(())
    }
    // Never silently use an old cached mapping against a different full version.
    pub fn check_version(&mut self, p: &[u8]) -> bool {
        let Some((id, [])) = split(p) else {
            return false;
        };
        if let Some(alias) = self.aliases.get_mut(&binding(p)) {
            if *alias != Some(id) {
                *alias = None;
                return false;
            }
        }
        true
    }
    // A short reference must have exactly one candidate in this capture.
    pub fn compact(&self, mut f: crate::Frame) -> Result<Vec<crate::Frame>, ()> {
        if f.k == 246 {
            if f.p.len() < 7 {
                return Err(());
            }
            let tag = f.p[4];
            f.p[4] = tag >> 4;
            f.p.insert(5, tag & 15);
        }
        if f.k == 247 {
            if f.p.len() < 5 || f.p.len() > 68 {
                return Err(());
            }
            let short = binding(&f.p);
            match self.aliases.get(&short) {
                Some(Some(key)) => {
                    f.p.splice(0..4, key.to_le_bytes());
                    f.k = 241;
                }
                Some(None) => return Err(()),
                None => f.k = 243,
            }
            return Ok(vec![f]);
        }
        if f.p.len() < 8 || !(2..=4).contains(&f.p[5]) {
            return Err(());
        }
        let short = binding(&f.p);
        let key = match self.aliases.get(&short) {
            Some(None) => return Err(()),
            Some(&id) => id,
            None => None,
        };
        let mut full = key.unwrap_or_default().to_le_bytes().to_vec();
        full.extend_from_slice(&f.p[4..7]);
        for i in 1..f.p[5] {
            full.extend_from_slice(&(u16::from(i) * u16::from(f.p[7])).to_le_bytes());
        }
        full.extend_from_slice(&f.p[8..]);
        f.p = full;
        let mut rows = expand(&f)?;
        if key.is_none() {
            for row in &mut rows {
                row.k = 243
            }
        }
        Ok(rows)
    }
    pub fn export(&self) -> Vec<Vec<u8>> {
        self.descriptors
            .iter()
            .map(|(id, d)| [id.to_le_bytes().as_slice(), d].concat())
            .collect()
    }
    pub fn render(&self, p: &[u8]) -> Result<Option<String>, ()> {
        let (id, mut v) = split(p).ok_or(())?;
        if v.is_empty() || v.len() > 64 {
            return Err(());
        }
        let Some(d) = self.descriptors.get(&id) else {
            return Ok(None);
        };
        let mut line = String::new();
        for &c in &d[1..] {
            if c < 128 {
                line.push(c as char);
                continue;
            }
            let code = leb(&mut v)?;
            if code & 1 != 0 {
                line.push('-')
            }
            let places = (c - 128) as usize;
            let value = code >> 1;
            let scale = 10u64.pow(places as u32);
            line.push_str(&(value / scale).to_string());
            if places != 0 {
                line.push_str(&format!(".{:0places$}", value % scale))
            }
        }
        if !v.is_empty() {
            return Err(());
        }
        if d[0] == 1 {
            line.push_str("\r\n");
        }
        Ok(Some(line))
    }
}

fn leb(v: &mut &[u8]) -> Result<u64, ()> {
    let mut code = 0u64;
    for shift in (0..=63).step_by(7) {
        let (&b, rest) = v.split_first().ok_or(())?;
        *v = rest;
        if (shift == 63 && b > 1) || (shift != 0 && b == 0) {
            return Err(());
        }
        code |= ((b & 127) as u64) << shift;
        if b < 128 {
            return Ok(code);
        }
    }
    Err(())
}
fn ordered(x: u64) -> u64 {
    (x >> 1) ^ 0u64.wrapping_sub(x & 1)
}

// Validate the complete batch before releasing any rows. Reuse the original
// 241 renderer so that signs, trailing zeroes and limits cannot diverge.
pub fn expand(f: &crate::Frame) -> Result<Vec<crate::Frame>, ()> {
    let p = &f.p;
    if f.q != 1 || p.len() < 11 || p.len() > 145 {
        return Err(());
    }
    let (mode, n, cols) = (p[8], p[9] as usize, p[10] as usize);
    if mode > 3 || !(2..=4).contains(&n) || !(1..=64).contains(&cols) || (mode != 0 && cols > 12) {
        return Err(());
    }
    let mut v = p.get(11 + 2 * (n - 1)..).ok_or(())?;
    let mut prior = [0u64; 64];
    let mut widths = &[][..];
    if mode == 3 {
        for base in &mut prior[..cols] {
            *base = ordered(leb(&mut v)?);
        }
        widths = v.get(..cols).ok_or(())?;
        if widths.iter().any(|tag| usize::from(tag >> 6) >= n) {
            return Err(());
        }
        v = &v[cols..];
    }
    let (mut bit, mut prev_ms, mut total) = (0, 0, 0);
    let mut rows = Vec::with_capacity(n);
    for r in 0..n {
        let dt = if r == 0 {
            0
        } else {
            crate::u16at(p, 11 + 2 * (r - 1))
        };
        if dt > 300 || dt < prev_ms {
            return Err(());
        }
        prev_ms = dt;
        if r == 1 && mode == 2 {
            widths = v.get(..cols).ok_or(())?;
            if widths.iter().any(|&w| w > 64) {
                return Err(());
            }
            v = &v[cols..];
        }
        let mut row = p[..8].to_vec();
        for c in 0..cols {
            let x = if mode < 2 || (mode == 2 && r == 0) {
                leb(&mut v)?
            } else {
                let mut x = 0u64;
                let width = if mode != 3 {
                    widths[c]
                } else if usize::from(widths[c] >> 6) == r {
                    0
                } else {
                    widths[c] & 63
                };
                for j in 0..width {
                    x |= (((v.first().ok_or(())? >> bit) & 1) as u64) << j;
                    bit += 1;
                    if bit == 8 {
                        bit = 0;
                        v = &v[1..];
                    }
                }
                x
            };
            let mut code = if mode == 3 {
                let value = (prior[c] as i64).checked_add(x as i64).ok_or(())? as u64;
                (value << 1) ^ 0u64.wrapping_sub(value >> 63)
            } else if r == 0 || mode == 0 {
                prior[c] = ordered(x);
                x
            } else {
                prior[c] = prior[c].wrapping_add(ordered(x));
                (prior[c] << 1) ^ 0u64.wrapping_sub(prior[c] >> 63)
            };
            while code >= 128 {
                row.push(code as u8 | 128);
                code >>= 7;
            }
            row.push(code as u8);
        }
        total += row.len() - 8;
        if row.len() > 72 || total > 128 {
            return Err(());
        }
        rows.push(crate::Frame {
            k: 241,
            q: 1,
            id: f.id,
            seq: f.seq.wrapping_add(r as u32),
            ms: f.ms.wrapping_add(dt as u32),
            p: row,
            raw: vec![],
        });
    }
    if bit != 0 {
        if v[0] >> bit != 0 {
            return Err(());
        }
        v = &v[1..];
    }
    if !v.is_empty() {
        return Err(());
    }
    Ok(rows)
}

#[test]
fn strict_payloads() {
    let mut c = Catalog::default();
    let d = [1u8, b'$', b'X', b',', 130];
    let id = d
        .iter()
        .fold(14695981039346656037u64, |h, b| {
            (h ^ *b as u64).wrapping_mul(1099511628211)
        })
        .to_le_bytes();
    let packet = |bytes: &[u8]| [id.as_slice(), bytes].concat();
    assert!(c.learn(&packet(&[1, b'$', 10, 130])).is_err());
    assert!(c.learn(&packet(&[1, b'$', b'Y', b',', 130])).is_err());
    assert!(c.render(&packet(&[1])).unwrap().is_none());
    c.learn(&packet(&d)).unwrap();
    assert_eq!(c.render(&packet(&[1])).unwrap().unwrap(), "$X,-0.00\r\n");
    for bad in [
        vec![],
        vec![128],
        vec![128, 0],
        vec![128; 10],
        vec![1, 1],
        vec![1; 65],
    ] {
        assert!(c.render(&packet(&bad)).is_err());
    }
}

#[test]
fn strict_batches() {
    let mut f = crate::Frame {
        k: 242,
        q: 1,
        id: 3,
        seq: u32::MAX,
        ms: u32::MAX,
        p: vec![],
        raw: vec![],
    };
    let mut check = |body: &[u8]| {
        f.p = [&[0u8; 8][..], body].concat();
        expand(&f)
    };
    let valid = [2, 2, 1, 10, 0, 1, 1, 0];
    let rows = check(&valid).unwrap();
    assert_eq!((rows[1].ms, rows[1].seq, rows[1].p[8]), (9, 0, 1));
    // Base -0 in row 1, offset 1 in row 0 gives +0. No signed rounding.
    let reference = [3, 2, 1, 10, 0, 1, 65, 1];
    let rows = check(&reference).unwrap();
    assert_eq!((rows[0].p[8], rows[1].p[8]), (0, 1));
    for n in 0..reference.len() {
        assert!(check(&reference[..n]).is_err());
    }
    for (at, value) in [(6, 129), (7, 3)] {
        let mut bad = reference;
        bad[at] = value;
        assert!(check(&bad).is_err());
    }
    let mut overflow = vec![3, 2, 1, 10, 0, 254];
    overflow.extend([255; 8]);
    overflow.extend([1, 1, 1]);
    assert!(check(&overflow).is_err());
    for n in 0..valid.len() {
        assert!(check(&valid[..n]).is_err());
    }
    for (i, x) in [
        (0, 4),
        (1, 1),
        (1, 5),
        (2, 0),
        (2, 13),
        (4, 2),
        (6, 65),
        (7, 2),
    ] {
        let mut bad = valid;
        bad[i] = x;
        assert!(check(&bad).is_err());
    }
    assert!(check(&[0, 3, 1, 80, 0, 50, 0, 1, 1, 1]).is_err());
    assert!(check(&[0, 2, 1, 0, 0, 1, 1, 0]).is_err());
    assert!(check(&[1, 2, 1, 0, 0, 1, 128, 0]).is_err());
    assert!(check(&[2, 2, 1, 0, 0, 1, 64, 255, 255, 255, 255, 255, 255, 255, 255]).is_ok());
}

#[test]
fn short_reference_requires_unique_format() {
    let f = crate::Frame {
        k: 243,
        q: 1,
        id: 1,
        seq: 1,
        ms: 0,
        p: vec![42, 0, 0, 0, 0, 2, 1, 100, 2, 4],
        raw: vec![],
    };
    let mut c = Catalog::default();
    assert_eq!(c.compact(f.clone()).unwrap()[0].k, 243);
    c.aliases.insert((42, [0; 3]), Some(42));
    let rows = c.compact(f.clone()).unwrap();
    assert_eq!(rows[1].ms, 100);
    assert_eq!(rows[1].k, 241);
    let mut changed = f.clone();
    changed.p[1] = 7;
    assert_eq!(c.compact(changed).unwrap()[0].k, 243);
    c.aliases.insert((42, [0; 3]), None);
    assert!(c.compact(f).is_err());
}
