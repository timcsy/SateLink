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

// Call with an empty Uint8Array during idle ticks. This never writes to a port.
export async function feedback(wasm, formats = []) {
  const {
    instance: { exports: m },
  } = await WebAssembly.instantiate(wasm);
  if (m.link_seed) for (const desc of formats) {
    const ptr=m.input(desc.length);
    new Uint8Array(m.memory.buffer,ptr,desc.length).set(desc);
    if(!m.link_seed()) throw Error("無效的格式檔");
  }
  return (chunk, elapsedMs, reset = false) => {
    const ptr = m.input(chunk.length);
    new Uint8Array(m.memory.buffer, ptr, chunk.length).set(chunk);
    const p = m.link_exchange(elapsedMs, Number(reset));
    const len = new DataView(m.memory.buffer).getUint32(p, true);
    return new Uint8Array(m.memory.buffer, p + 4, len).slice();
  };
}

// Independent decoder. No serial writes. raw is the serial transcript, not CSV.
export async function messages(wasm) {
  const {
    instance: { exports: m },
  } = await WebAssembly.instantiate(wasm);
  const enc = new TextEncoder(),
    dec = new TextDecoder();
  return (bytes, { interval = 0, temp = 18, schemas = [], calibration = null, sequence_prefix = null } = {}) => {
    if (!(bytes instanceof Uint8Array))
      throw new TypeError("Expected Uint8Array");
    const header = enc.encode(
      JSON.stringify({ interval, temp, schemas, calibration, sequence_prefix }) + "\n",
    );
    const size = bytes.length + header.length,
      ptr = m.input(size);
    const view = new Uint8Array(m.memory.buffer, ptr, size);
    view.set(header);
    view.set(bytes, header.length);
    const out = m.messages();
    const report = JSON.parse(
      dec.decode(new Uint8Array(m.memory.buffer, out, m.size())),
    );
    if (report.error) throw new Error(report.error);
    return report;
  };
}
