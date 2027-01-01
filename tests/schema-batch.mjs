import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { messages, station } from "../station/client.mjs";
const wasm = fs.readFileSync("dist/satelink.wasm");
const convert = await messages(wasm),
  decode = await station(wasm);
function capture(which, profile) {
  const {
    stdout: wire,
    stderr,
    status,
  } = spawnSync("dist/" + which, [String(profile), "1"], {
    env: { ...process.env, TRACE_SL: "1" },
  });
  assert.equal(status, 0, stderr.toString());
  const times = stderr.toString().trim().split("\n").map(Number),
    frames = [];
  for (let i = 0; i < wire.length;) {
    const b = wire.subarray(i, i + 21 + wire.readUInt16LE(i + 17));
    const k = b[3],
      n = k === 240 ? 0 : k === 241 ? 1 : k === 243 ? b[24] : b[28],
      ms = b.readUInt32LE(13);
    const at = times[frames.length];
    const samples = Array.from(
      { length: n },
      (_, j) =>
        (ms +
          (j
            ? k === 243
              ? j * b[26]
              : b.readUInt16LE(30 + 2 * (j - 1))
            : 0)) >>>
        0,
    );
    frames.push({ b, k, n, ms, at, samples });
    i += b.length;
  }
  assert.equal(times.length, frames.length);
  const report = convert(wire);
  assert.equal(report.custom, 160);
  assert.equal(report.invalid, 0);
  assert.equal(decode(wire, "binary").frames, frames.length);
  return { frames, wire, report };
}
const modes = new Set();
let pair;
for (const profile of [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
  const old = capture("immediate", profile),
    next = capture("fixture", profile);
  const text = execFileSync("dist/fixture", [String(profile), "0"]);
  assert.equal(next.report.raw, text.toString());
  assert.equal(next.report.raw, old.report.raw);
  assert.equal(next.report.timeline, old.report.timeline);
  assert.deepEqual(
    next.frames.flatMap((f) => f.samples),
    old.frames.flatMap((f) => f.samples),
  );
  assert.deepEqual(
    execFileSync("dist/satelink", ["--messages", "-"], {
      input: next.wire,
      stdio: ["pipe", "pipe", "pipe"],
    }),
    text,
  );
  assert(next.wire.length <= old.wire.length);
  const counts = [0, 0, 0];
  for (const f of next.frames)
    if (f.k === 242 || f.k === 243) {
      const mode = f.b[f.k === 242 ? 27 : 23];
      counts[mode]++;
      modes.add(mode);
    }
  console.log(
    "profile",
    profile,
    "bytes",
    old.wire.length,
    next.wire.length,
    "raw/delta/packed",
    counts,
  );
  if (profile === 0) fs.writeFileSync("dist/custom.bin", next.wire);
  if (profile === 8) {
    pair = [old, next];
    assert.deepEqual(
      next.frames.filter((f) => f.k === 240).map((f) => f.ms),
      [0, 1600, 3200, 8000, 12800],
    );
    assert.equal(next.frames.filter((f) => f.k === 243).length, 32);
  }
}
assert.equal(modes.size, 3);
const cat = (frames) => Buffer.concat(frames.map((f) => f.b));
const [old, next] = pair;
for (const stream of pair) {
  for (const baud of [2400, 4800, 9600, 115200]) {
    let done = 0;
    const queue = [],
      uart = [];
    for (const f of stream.frames) {
      done = Math.max(f.at, done) + (f.b.length * 10000) / baud;
      for (const ms of f.samples) {
        queue.push(f.at - ms);
        uart.push(done - ms);
      }
    }
    const stats = (a) =>
      [
        a.reduce((x, y) => x + y) / a.length,
        a.sort((x, y) => x - y)[Math.ceil(a.length * 0.95) - 1],
        Math.max(...a),
      ].map((x) => x.toFixed(2));
    console.log("latency mean/p95/max ms", baud, stats(queue), stats(uart));
    assert(Math.max(...queue) <= 300);
  }
  const lines = stream.report.raw.trimEnd().split("\r\n");
  const bare = cat(stream.frames.filter((f) => f.n));
  assert.equal(convert(bare).pending, 160);
  assert.equal(
    convert(bare, { schemas: stream.report.schemas }).raw,
    stream.report.raw,
  );
  for (let i = 0; i < stream.frames.length; i++) {
    const tail = stream.frames.slice(i);
    const n = tail.reduce((v, f) => v + f.n, 0);
    const r = convert(cat(tail));
    assert.equal(r.custom, tail.some((f) => !f.n) ? n : 0);
    assert.equal(
      convert(cat(tail), { schemas: stream.report.schemas }).raw,
      lines.slice(160 - n).join("\r\n") + "\r\n",
    );
  }
  const duplicate = convert(Buffer.concat([stream.wire, stream.wire]));
  assert.equal(duplicate.raw, stream.report.raw);
  for (const loss of [0, 0.1, 0.3, 0.5, 0.8]) {
    let received = 0,
      restored = 0,
      worst = 160;
    for (let t = 0; t < 100; t++) {
      let seed = 1729 + t * 9871;
      const kept = stream.frames.filter(
        () =>
          (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 >=
          loss,
      );
      const expected = kept
        .flatMap((f) => f.samples.map((ms) => lines[ms / 100] + "\r\n"))
        .join("");
      const n = kept.reduce((v, f) => v + f.n, 0);
      if (!kept.length) {
        worst = 0;
        continue;
      }
      const r = convert(cat(kept));
      assert.equal(r.custom + r.pending, n);
      assert.equal(r.raw, kept.some((f) => !f.n) ? expected : "");
      assert.equal(
        convert(cat(kept), { schemas: stream.report.schemas }).raw,
        expected,
      );
      received += n;
      restored += r.custom;
      worst = Math.min(worst, r.custom);
    }
    console.log({ loss, received, restored, worst });
  }
  for (const ms of [100, 500, 2000, 6000]) {
    const kept = stream.frames.filter((f) => f.at < 5000 || f.at >= 5000 + ms);
    const r = convert(cat(kept));
    assert.equal(
      r.custom,
      kept.reduce((v, f) => v + f.n, 0),
    );
    console.log("outage", ms, r.custom);
  }
}
const batch = next.frames.find((f) => f.n === 4);
const broken = Buffer.from(next.wire);
broken[batch.b.byteOffset - next.wire.byteOffset + 30] ^= 1;
assert.equal(convert(broken).custom, 156);
console.log("Schema batches recover at next packet");

// No reverse traffic. The warm receiver already knows the descriptor.
// A new receiver joins 100 ms after an advertisement at 8 s.
for (const which of ["immediate", "fixture"]) {
  const run = (binary) =>
    execFileSync("dist/" + which, ["8", String(binary)], {
      env: { ...process.env, SL_LONG: "1" },
    });
  const wire = run(1),
    report = convert(wire);
  assert.equal(report.raw, run(0).toString());
  const frames = [];
  for (let i = 0; i < wire.length;) {
    const b = wire.subarray(i, i + 21 + wire.readUInt16LE(i + 17));
    const k = b[3],
      ms = b.readUInt32LE(13),
      n = k === 240 ? 0 : k === 241 ? 1 : k === 242 ? b[28] : b[24];
    frames.push({ b, ms, k, n });
    i += b.length;
  }
  const stable = frames.filter((f) => f.ms >= 8000 && f.ms < 176000);
  const preloaded = frames.filter((f) => f.ms > 8000 && f.n);
  const nextFormat = frames.find((f) => f.ms > 8000 && !f.n);
  const late = frames.filter((f) => f.ms > 8000 && f.ms < nextFormat.ms);
  assert.equal(
    convert(cat(late)).pending,
    late.reduce((s, f) => s + f.n, 0),
  );
  assert.equal(
    convert(cat([...late, nextFormat])).custom,
    late.reduce((s, f) => s + f.n, 0),
  );
  const warm = convert(cat(preloaded), { schemas: report.schemas });
  assert.equal(
    warm.custom,
    preloaded.reduce((s, f) => s + f.n, 0),
  );
  assert.equal(
    warm.raw,
    report.raw
      .split("\r\n")
      .slice(1800 - warm.custom)
      .join("\r\n"),
  );
  console.log(
    which,
    "180s",
    wire.length,
    "stable B/line",
    cat(stable).length / stable.reduce((s, f) => s + f.n, 0),
    "next broadcast ms",
    nextFormat.ms - 8000,
    "warm records",
    warm.custom,
  );
}
// Switching names after the stable phase must never reuse the previous format.
const change = capture("fixture", 13);
const first = change.frames.find((f) => !f.n),
  before = change.frames.filter((f) => f.n && f.ms < 7100),
  after = change.frames.filter((f) => f.n && f.ms >= 7100);
const partial = convert(cat([first, ...before, ...after]));
assert.equal(partial.custom, 71);
assert.equal(partial.pending, 89);
assert(!partial.raw.includes("$Science"));
