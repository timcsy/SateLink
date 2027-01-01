use std::io::{self, Read};
fn main() -> io::Result<()> {
    let mut bytes = vec![];
    let mut args = std::env::args().skip(1).peekable();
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
