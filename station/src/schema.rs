// Descriptors are data only. Never evaluate format strings from the radio.
use std::collections::BTreeMap;
#[derive(Default)]
pub struct Catalog(BTreeMap<u64, Vec<u8>>);
fn split(p: &[u8]) -> Option<(u64, &[u8])> {
    Some((u64::from_le_bytes(p.get(..8)?.try_into().ok()?), &p[8..]))
}
impl Catalog {
    pub fn learn(&mut self, p: &[u8]) -> Result<(), &'static str> {
        let err = "無效的訊息格式";
        let (id, d) = split(p).ok_or(err)?;
        if !d.starts_with(&[1, b'$'])
            || d.len() > 80
            || !d.iter().any(|x| *x >= 128)
            || !d[1..].iter().all(|x| matches!(x,32..=126|128..=137))
            || d.iter().fold(14695981039346656037u64, |h, b| {
                (h ^ *b as u64).wrapping_mul(1099511628211)
            }) != id
        {
            return Err(err);
        }
        if self.0.get(&id).is_some_and(|old| old != d) {
            return Err("訊息格式識別碼衝突");
        }
        self.0.insert(id, d.to_vec());
        Ok(())
    }
    pub fn export(&self) -> Vec<Vec<u8>> {
        self.0
            .iter()
            .map(|(id, d)| [id.to_le_bytes().as_slice(), d].concat())
            .collect()
    }
    pub fn render(&self, p: &[u8]) -> Result<Option<String>, ()> {
        let (id, mut v) = split(p).ok_or(())?;
        if v.is_empty() || v.len() > 64 {
            return Err(());
        }
        let Some(d) = self.0.get(&id) else {
            return Ok(None);
        };
        let mut line = String::new();
        for &c in &d[1..] {
            if c < 128 {
                line.push(c as char);
                continue;
            }
            let mut code = 0u64;
            let mut shift = 0;
            loop {
                let (&b, rest) = v.split_first().ok_or(())?;
                v = rest;
                if shift > 63 || (shift == 63 && b > 1) || (shift != 0 && b == 0) {
                    return Err(());
                }
                code |= ((b & 127) as u64) << shift;
                if b < 128 {
                    break;
                }
                shift += 7;
            }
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
        line.push_str("\r\n");
        Ok(Some(line))
    }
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
