use std::io::{self, Read, Write};
fn main() -> io::Result<()> {
    let mut bytes = vec![];
    let mut args = std::env::args().skip(1).peekable();
    let mut options = serde_json::json!({"interval":0,"temp":18});
    let messages = args.peek().is_some_and(|s| s == "--messages");
    if messages {
        args.next();
        while let Some(flag) = args.next_if(|s| s.starts_with("--")) {
            let value = args.next().ok_or_else(|| {
                io::Error::new(io::ErrorKind::InvalidInput, "Missing option value")
            })?;
            let key = match flag.as_str() {
                "--interval" => "interval",
                "--schemas" => {
                    options["schemas"] = serde_json::from_slice(&std::fs::read(value)?)?;
                    continue;
                }
                "--temp" => "temp",
                "--calibration" => "calibration",
                _ => return Err(io::Error::new(io::ErrorKind::InvalidInput, flag)),
            };
            options[key] = serde_json::from_str(&value)?;
        }
    }
    let text = args.peek().is_some_and(|s| s == "--text");
    if text {
        args.next();
    }
    match args.next().as_deref() {
        Some("-") | None => {
            io::stdin().read_to_end(&mut bytes)?;
        }
        Some(path) => bytes = std::fs::read(path)?,
    }
    if messages {
        if args.next().is_some() || text {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Use --messages [options] file.bin",
            ));
        }
        let report = satelink::messages::convert(&bytes, &options)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        eprintln!(
            "counts={} skipped={} errors={} adc_missing={}",
            report["counts"], report["skipped"], report["errors"], report["adc_missing"]
        );
        eprintln!(
            "custom={} pending={} invalid={}",
            report["custom"], report["pending"], report["invalid"]
        );
        if let Some(bytes) = report["octets"].as_array().filter(|b| !b.is_empty()) {
            return io::stdout().write_all(
                &bytes
                    .iter()
                    .map(|x| x.as_u64().unwrap() as u8)
                    .collect::<Vec<_>>(),
            );
        }
        return io::stdout().write_all(report["raw"].as_str().unwrap().as_bytes());
    }
    let report = if text {
        satelink::text::decode(&bytes)
    } else {
        satelink::decode(&bytes)
    };
    for line in report.lines() {
        if line.starts_with('#') {
            eprintln!("{}", line)
        } else {
            println!("{}", line)
        }
    }
    Ok(())
}
