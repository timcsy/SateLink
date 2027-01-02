// SL 0x70 preserves the original bytes, including terminators. Records may
// span frames. Never splice an orphan fragment onto a neighbouring line.
use crate::{
    carousel::Collector,
    schema::{expand, Catalog},
    Frame,
};
use std::collections::VecDeque;
#[derive(Default)]
pub struct Assembly {
    partial: Option<(u32, Vec<u8>)>,
    last: Option<u32>,
}
impl Assembly {
    pub fn accept(&mut self, f: &Frame) -> Result<Option<Vec<u8>>, &'static str> {
        if f.q != 1 || f.p.len() < 3 {
            return Err("invalid record");
        }
        let flags = f.p[0];
        let len = f.p[1] as usize;
        if flags > 63
            || (flags & 8 == 0 && flags & 48 != 0)
            || (flags & 8 != 0 && (flags & 6 != 0 || len > 183))
            || len == 0
            || len > 192
        {
            return Err("invalid length");
        }
        let b = &f.p[2..];
        let mut value = Vec::with_capacity(len);
        if flags & 1 == 0 {
            if b.len() != len {
                return Err("short record");
            }
            value.extend(b);
        } else {
            let mut it = b.iter().flat_map(|x| [x >> 4, x & 15]);
            for _ in 0..len {
                value.push(match it.next().ok_or("short packed record")? {
                    15 => (it.next().ok_or("escape")? << 4) | it.next().ok_or("escape")?,
                    n => b"0123456789,.-\r\n"[n as usize],
                })
            }
            if it.next().unwrap_or(0) != 0 || it.next().is_some() {
                return Err("padding");
            }
        }
        if flags & 8 != 0 {
            let mut line = if flags & 16 == 0 {
                b"$GP".to_vec()
            } else {
                b"$GN".to_vec()
            };
            line.extend_from_slice(if flags & 32 == 0 { b"GGA," } else { b"RMC," });
            line.extend(value);
            line.extend_from_slice(b"\r\n");
            value = line;
        }
        if self
            .last
            .is_some_and(|n| !(1..0x80000000).contains(&f.seq.wrapping_sub(n)))
        {
            return Ok(None);
        }
        self.last = Some(f.seq);
        let old = self.partial.take();
        if flags & 2 != 0 {
            let (seq, mut prefix) = old.ok_or("missing start")?;
            if f.seq != seq.wrapping_add(1) || prefix.len() + len > 65536 {
                return Err("fragment gap");
            }
            prefix.extend(value);
            value = prefix;
        }
        if flags & 4 != 0 {
            self.partial = Some((f.seq, value));
            return Ok(None);
        }
        Ok(Some(value))
    }
    pub fn incomplete(&self) -> bool {
        self.partial.is_some()
    }
}

// One decoder per source. The offline converter can recover arbitrarily old
// schema messages in a second pass. Live receivers bound the wait queue.
#[derive(Default)]
pub struct Decoder {
    assembly: Assembly,
    maps: Catalog,
    parts: Collector,
    waiting: VecDeque<Frame>,
    recent: VecDeque<(u32, u32)>,
}
impl Decoder {
    pub fn push(&mut self, frame: &Frame) -> Result<Vec<Vec<u8>>, &'static str> {
        if frame.k == 112 {
            return Ok(self.assembly.accept(frame)?.into_iter().collect());
        }
        if !(240..=254).contains(&frame.k) {
            return Ok(vec![]);
        }
        let mut f = frame.clone();
        let mut learned = false;
        if let Some(desc) = self.parts.accept(&mut f).map_err(|_| "fragment")? {
            self.maps.learn(&desc)?;
            learned = true;
        }
        if matches!(f.k, 240 | 244) {
            if f.q != 1 {
                return Err("bad format quality");
            }
            self.maps.learn(&f.p)?;
            learned = true;
        }
        let mut queue = if learned {
            std::mem::take(&mut self.waiting)
        } else {
            VecDeque::new()
        };
        if matches!(f.k, 241..=243 | 246 | 247) {
            queue.push_back(f);
        }
        let mut records = vec![];
        for original in queue {
            let frames = match original.k {
                242 => expand(&original),
                243 | 246 | 247 => self.maps.compact(original.clone()),
                _ => Ok(vec![original.clone()]),
            }
            .map_err(|_| "schema batch")?;
            let mut pending = false;
            for sample in frames {
                if sample.q != 1 {
                    return Err("bad sample");
                }
                let key = (sample.seq, sample.ms);
                if self.recent.contains(&key) {
                    continue;
                }
                if sample.k == 243 {
                    pending = true;
                    continue;
                }
                if let Some(line) = self.maps.render(&sample.p).map_err(|_| "schema fields")? {
                    self.recent.push_back(key);
                    if self.recent.len() > 512 {
                        self.recent.pop_front();
                    }
                    records.push(line.into_bytes());
                } else {
                    pending = true;
                }
            }
            if pending {
                if self.waiting.len() >= 256 {
                    self.waiting.pop_front();
                }
                self.waiting.push_back(original);
            }
        }
        Ok(records)
    }
    pub fn waiting(&self) -> usize {
        self.waiting.len()
    }
}
