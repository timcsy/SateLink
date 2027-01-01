import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { messages, feedback } from "../station/client.mjs";
import { radio, cat, split } from "./radio.mjs";
const wasm = fs.readFileSync("dist/satelink.wasm");
const decode = await messages(wasm);
const legacy = process.env.FOR_BASE_WASM
  ? await messages(fs.readFileSync(process.env.FOR_BASE_WASM))
  : decode;
const count = 1800;
// Independent size oracle using BigInt and the unbatched reference frames.
function unpack(row) {
  const values = [];
  let v = 0n,
    shift = 0n;
  for (const byte of row.b.subarray(27, -2)) {
    v |= BigInt(byte & 127) << shift;
    if (byte & 128) {
      shift += 7n;
      continue;
    }
    values.push((v >> 1n) ^ -(v & 1n));
    v = shift = 0n;
  }
  return values;
}
function checkMinimum(frames, source) {
  const width = (x) => (x === 0n ? 0 : x.toString(2).length);
  const sign = (x) => (x < 0n ? -2n * x - 1n : 2n * x);
  const size = (x) => Math.max(1, Math.ceil(width(sign(x)) / 7));
  let index = 0;
  for (const f of frames) {
    const rows = source.slice(index, index + f.n);
    index += f.n;
    if (f.n < 2 || rows[0].length > 12) continue;
    let raw = 0,
      delta = 0,
      packed = 0,
      base = 0,
      db = 0,
      fb = 0,
      valid = true;
    for (let c = 0; c < rows[0].length; c++) {
      const v = rows.map((row) => row[c]),
        min = v.reduce((a, b) => (a < b ? a : b));
      const d = v.slice(1).map((x, i) => BigInt.asIntN(64, x - v[i]));
      const w = Math.max(...v.map((x) => width(x - min)));
      valid &&= w <= 63;
      raw += v.reduce((n, x) => n + size(x), 0);
      delta += size(v[0]) + d.reduce((n, x) => n + size(x), 0);
      packed += size(v[0]) + 1;
      db += Math.max(...d.map((x) => width(sign(x)))) * d.length;
      base += size(min) + 1;
      fb += w * d.length;
    }
    const costs = [
      raw,
      delta,
      packed + Math.ceil(db / 8),
      valid ? base + Math.ceil(fb / 8) : Infinity,
    ];
    const best = Math.min(...costs);
    const regular = f.k === 246 || f.k === 253;
    assert.equal(regular ? f.b[23] >> 4 : f.b[27], costs.indexOf(best));
    assert.equal(
      f.b.length - (f.k >= 251 ? 29 : 0) - (regular ? 28 : 32 + 2 * (f.n - 1)),
      best,
    );
  }
  assert.equal(index, count);
}
async function fly(binary, profile, jitter = false, period = 100) {
  const tx = radio("dist/for/" + binary),
    rx = await feedback(wasm),
    out = [];
  try {
    for (let i = 0; i < count; i++) {
      const t = i * period + (jitter ? [0, -2, -1, -3][i % 4] : 0);
      const { frames } = await tx.step(t, profile, i);
      out.push(...frames);
      if (!i) {
        const ack = Buffer.from(rx(cat(frames), 0));
        assert.equal(ack.length, 29);
        out.push(...(await tx.step(90, -1, 0, ack)).frames);
      }
    }
    out.push(...(await tx.step(count * period, -2)).frames);
    return out;
  } finally {
    tx.close();
  }
}
function stats(frames) {
  let bytes = 0,
    payload = 0,
    finish = 0;
  const modes = [0, 0, 0, 0],
    times = [];
  for (const f of frames) {
    bytes += f.b.length;
    finish = Math.max(f.at, finish) + (f.b.length * 10000) / 9600;
    if (!f.n) continue;
    const regular = [246, 253].includes(f.k);
    if (f.n > 1) modes[regular ? f.b[23] >> 4 : f.b[27]]++;
    payload +=
      f.b.length -
      (f.k >= 251 ? 29 : 0) -
      (f.n === 1 ? 25 : regular ? 28 : 32 + 2 * (f.n - 1));
    for (let j = 0; j < f.n; j++)
      times.push(
        finish -
          f.ms -
          (j === 0
            ? 0
            : regular
              ? j * f.b[25]
              : f.b.readUInt16LE(30 + 2 * (j - 1))),
      );
  }
  assert.equal(times.length, count);
  times.sort((a, b) => a - b);
  return [
    bytes,
    payload,
    modes[3],
    (times.reduce((s, x) => s + x, 0) / count).toFixed(3),
    times[Math.ceil(count * 0.95) - 1].toFixed(3),
    (3.3 * (0.015 * 180 + (0.085 * bytes * 10) / 9600)).toFixed(5),
  ];
}
const rows = [
  "profile,raw_leb,old_bytes,old_payload,old_for,old_mean_ms,old_p95_ms,old_tx_rx_J,new_bytes,new_payload,new_for,new_mean_ms,new_p95_ms,new_tx_rx_J",
];
const run = (id, flag) =>
  execFileSync("dist/immediate", [String(id), String(flag)], {
    env: { ...process.env, SL_LONG: "1" },
  });
for (const id of [0, 8, 3, 22, 23, 24, 16, 17, 18, 19, 20, 21, 10, 9]) {
  const text = run(id, 0).toString(),
    raw = split(run(id, 1))
      .filter((f) => f.k === 241)
      .reduce((n, f) => n + f.b.length - 29, 0);
  const old = await fly("base", id),
    next = await fly("next", id);
  assert.equal(old.length, next.length);
  checkMinimum(
    next,
    split(run(id, 1))
      .filter((f) => f.k === 241)
      .map(unpack),
  );
  const ref = legacy(cat(old));
  assert.equal(ref.raw, text);
  assert.equal(decode(cat(old)).raw, text);
  const result = decode(cat(next));
  assert.equal(result.raw, text);
  assert.equal(result.timeline, ref.timeline);
  assert.equal(result.invalid, 0);
  for (let i = 0; i < next.length; i++) {
    const a = old[i],
      b = next[i];
    assert.equal(a.at, b.at);
    assert.equal(a.k, b.k);
    if (a.b.length === b.b.length) assert.deepEqual(a.b, b.b);
    else {
      assert(b.b.length < a.b.length);
      assert.equal(b.b[23] >> 4, 3);
    }
  }
  for (const loss of [0.1, 0.3, 0.5, 0.8]) {
    let seed = 512;
    const filter = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 >= loss;
    const keep = next.map((_, i) => !i || filter());
    const received = (frames) => frames.filter((_, i) => keep[i]);
    const a = legacy(cat(received(old))),
      b = decode(cat(received(next)));
    assert.equal(a.raw, b.raw);
    assert.equal(a.timeline, b.timeline);
    assert.equal(
      b.custom,
      received(next).reduce((n, f) => n + f.n, 0),
    );
  }
  const data = [id, raw, ...stats(old), ...stats(next)];
  console.log(data.join(","));
  rows.push(data.join(","));
  if (id === 16) {
    assert(stats(next)[2] > 400);
    fs.writeFileSync("dist/for/adc.bin", cat(next));
    assert.equal(
      execFileSync("dist/satelink", ["--messages", "-"], {
        input: cat(next),
        stdio: ["pipe", "pipe", "pipe"],
      }).toString(),
      text,
    );
    const late = next.filter((f) => f.at >= 5000);
    assert.equal(
      decode(cat(late)).custom,
      late.reduce((n, f) => n + f.n, 0),
    );
  }
}
for (const period of [100, 120, 150]) {
  const a = await fly("base", 16, true, period),
    b = await fly("next", 16, true, period);
  const r = decode(cat(b)),
    ref = legacy(cat(a));
  assert.equal(r.custom, count);
  assert.equal(r.timeline, ref.timeline);
  assert.equal(r.raw, ref.raw);
  checkMinimum(
    b,
    split(run(16, 1))
      .filter((f) => f.k === 241)
      .map(unpack),
  );
  if (period === 100)
    assert(b.some((f) => [242, 252].includes(f.k) && f.b[27] === 3));
}
fs.writeFileSync("dist/for/results.csv", rows.join("\n") + "\n");
