// Legacy classroom text carries no capture time. Leave unavailable fields blank.
fn line(s: &str) -> Option<String> {
    let (seq, val) = if let Some(t) = s.strip_prefix("$Temp,") {
        (String::new(), t)
    } else {
        let (prefix, rest) = s.split_once(',')?;
        if prefix.is_empty() || !prefix.bytes().all(|x| x.is_ascii_alphanumeric() || x == b'_') {
            return None;
        }
        let (a, b) = rest.split_once(",TEMP,")?;
        (a.parse::<u32>().ok()?.to_string(), b)
    };
    if val == "NA" {
        return Some(format!("{seq},4,"));
    }
    let x = val.strip_prefix('-').unwrap_or(val);
    let (a, b) = x.split_once('.').unwrap_or((x, ""));
    if !a.bytes().all(|c| c.is_ascii_digit())
        || !b.bytes().all(|c| c.is_ascii_digit())
        || b.len() > 2
    {
        return None;
    }
    let v = a
        .parse::<i64>()
        .ok()?
        .checked_mul(100)?
        .checked_add(format!("{b:0<2}").parse::<i64>().ok()?)?;
    let raw = i16::try_from(if val.starts_with('-') { -v } else { v }).ok()?;
    Some(format!("{seq},1,{raw}"))
}
pub fn decode(data: &[u8]) -> String {
    let mut csv = String::from("sequence,flags,temperature_centiC\n");
    let (mut n, mut bad) = (0, 0);
    for row in String::from_utf8_lossy(data).lines() {
        if let Some(v) = line(row) {
            csv.push_str(&v);
            csv.push('\n');
            n += 1
        } else {
            bad += 1
        }
    }
    format!("#status,{n},0,{bad},0,0\n{csv}")
}
#[test]
fn legacy() {
    assert_eq!(line("SENSOR,42,TEMP,-0.05").unwrap(), "42,1,-5");
    assert_eq!(line("$Temp,NA").unwrap(), ",4,");
    assert!(line("$Temp,12.345").is_none());
}
