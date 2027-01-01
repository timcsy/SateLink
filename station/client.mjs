// Reusable browser / Node adapter. One instance can decode many independent logs.
export async function station(wasm) {
  const {
    instance: { exports: m },
  } = await WebAssembly.instantiate(wasm);
  return (bytes, format = "binary") => {
    if (!(bytes instanceof Uint8Array))
      throw new TypeError("Expected Uint8Array");
    if (!["binary", "text"].includes(format))
      throw new TypeError("Unknown format");
    const ptr = m.input(bytes.length);
    new Uint8Array(m.memory.buffer, ptr, bytes.length).set(bytes);
    const addr = m.run(Number(format === "text"));
    const output = new TextDecoder().decode(
      new Uint8Array(m.memory.buffer, addr, m.size()),
    );
    const lines = output.trimEnd().split("\n");
    const [, frames, skipped, errors, unknown, recovered] = lines
      .shift()
      .split(",")
      .map(Number);
    const events = [];
    while (lines[0].startsWith("#event")) {
      const [, flight, ms, type] = lines.shift().split(",").map(Number);
      events.push({ flight, ms, type });
    }
    return {
      frames,
      skipped,
      errors,
      unknown,
      recovered,
      events,
      csv: lines.join("\n") + "\n",
    };
  };
}
