// One optional XOR equation per cycle. The descriptor fingerprint is checked
// again by Catalog before any received measurements may use the result.
use crate::{schema::Catalog, Frame};
use std::collections::BTreeMap;
#[derive(Default)]
pub struct Collector {
    parts: BTreeMap<(u32, u64, usize, usize), Vec<Option<Vec<u8>>>>,
}
impl Collector {
    pub fn accept(&mut self, f: &mut Frame) -> Result<Option<Vec<u8>>, ()> {
        if !(250..=254).contains(&f.k) {
            return Ok(None);
        }
        if f.q != 1 {
            return Err(());
        }
        let (id, p) = if f.k == 250 {
            if f.p.len() != 8 {
                return Err(());
            }
            (u64::from(f.seq) | (u64::from(f.ms) << 32), f.p.clone())
        } else {
            if f.p.len() < 29 {
                return Err(());
            }
            let t = f.p.split_off(f.p.len() - 29);
            f.k = [241, 242, 246, 247][usize::from(f.k - 251)];
            let guard = if f.k <= 242 { 8 } else { 4 };
            if f.p.get(..guard) != Some(&t[..guard]) {
                return Err(());
            }
            (
                u64::from_le_bytes(t[..8].try_into().unwrap()),
                t[8..].to_vec(),
            )
        };
        let n = usize::from(p[0]);
        let i = usize::from(p[1]);
        let width = p.len() - 2;
        let k = n.div_ceil(width);
        if !(3..=80).contains(&n) || i > k || (k == 1 && i == k) {
            return Err(());
        }
        let key = (f.id, id, n, width);
        if self.parts.len() >= 32 && !self.parts.contains_key(&key) {
            self.parts.pop_first();
        }
        let v = self.parts.entry(key).or_insert_with(|| vec![None; k + 1]);
        v[i] = Some(p[2..].to_vec());
        if v.iter().flatten().count() < k {
            return Ok(None);
        }
        let mut map = id.to_le_bytes().to_vec();
        for block in &v[..k] {
            if let Some(data) = block {
                map.extend(data)
            } else {
                let mut recovered = vec![0; width];
                for data in v.iter().flatten() {
                    for (a, b) in recovered.iter_mut().zip(data) {
                        *a ^= b;
                    }
                }
                map.extend(recovered);
            }
        }
        map.truncate(8 + n);
        self.parts.remove(&key);
        Catalog::default().learn(&map).map_err(|_| ())?;
        Ok(Some(map))
    }
}

#[test]
fn reject_wrong_map_and_separate_flights() {
    let d = b"\x01$Sensor,\x82";
    let hash = d.iter().fold(14695981039346656037u64, |h, b| {
        (h ^ *b as u64).wrapping_mul(1099511628211)
    });
    let make = |flight, index, bytes: &[u8]| {
        let mut p = vec![d.len() as u8, index];
        p.extend(bytes);
        p.resize(8, 0);
        crate::parse(&crate::link::wire(
            250,
            1,
            flight,
            hash as u32,
            (hash >> 32) as u32,
            &p,
        ))
        .unwrap()
    };
    let mut c = Collector::default();
    assert!(c.accept(&mut make(1, 0, &d[..6])).unwrap().is_none());
    assert!(c.accept(&mut make(2, 1, &d[6..])).unwrap().is_none());
    assert!(c.accept(&mut make(1, 1, b"zz,\x82")).is_err());
    assert!(c.accept(&mut make(1, 255, b"")).is_err());
    let map = c.accept(&mut make(2, 0, &d[..6])).unwrap().unwrap();
    assert_eq!(&map[8..], d);
}
