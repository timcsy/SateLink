import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { messages, feedback, station } from "../station/client.mjs";
const wasm = fs.readFileSync("dist/satelink.wasm");
const convert = await messages(wasm),
  decode = await station(wasm);
const cat = (frames) => Buffer.concat(frames.map((f) => f.b));
const empty = Buffer.alloc(0);
function split(buf, at) {
  const frames = [];
  for (let pos = 0; pos < buf.length;) {
    const b = buf.subarray(pos, pos + 21 + buf.readUInt16LE(pos + 17));
    const k = b[3],
      ms = b.readUInt32LE(13);
    const n = [240, 244, 245, 231].includes(k)
      ? 0
      : k === 241 || k === 247
        ? 1
        : k === 246
          ? b[23] & 15
          : k === 243
            ? b[24]
            : b[28];
    assert.equal(b.length, 21 + b.readUInt16LE(17));
    frames.push({ b, k, ms, n, at: at ?? ms + 100 * Math.max(n - 1, 0) });
    pos += b.length;
  }
  return frames;
}
const legacy = split(execFileSync("dist/fixture", ["8", "1"]));
const text = execFileSync("dist/fixture", ["8", "0"]).toString();
const lines = text.trimEnd().split("\r\n");
const schemas = convert(cat(legacy)).schemas;
const golden = (frames) =>
  frames
    .flatMap((f) =>
      Array.from({ length: f.n }, (_, j) => lines[f.ms / 100 + j] + "\r\n"),
    )
    .join("");
function radio() {
  const p = spawn("dist/duplex", [], { stdio: ["pipe", "pipe", "inherit"] });
  const it = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  return {
    async step(at, profile = -1, i = 0, input = empty) {
      p.stdin.write(
        at +
          " " +
          profile +
          " " +
          i +
          " " +
          (input.length ? input.toString("hex") : "-") +
          "\n",
      );
      const { value, done } = await it.next();
      assert(!done, "duplex simulator stopped");
      const [state, hex] = value.split(" ");
      return { state: +state, frames: split(Buffer.from(hex, "hex"), at) };
    },
    close() {
      p.stdin.end();
    },
  };
}
async function flight(kind, count = 160) {
  const tx = radio(),
    link = await feedback(wasm);
  const sent = [],
    states = [],
    received = [];
  let ackBytes = 0,
    rateBytes = 0;
  try {
    for (let i = 0; i < count; i++) {
      const t = i * 100;
      const step = await tx.step(t, 8, i);
      sent.push(...step.frames);
      states.push(step.state);
      const delivered = step.frames.filter(
        (f) => (kind !== "late" || t >= 300) && (kind !== "retry" || t >= 100),
      );
      received.push(...delivered);
      const back = split(Buffer.from(link(cat(delivered), t)), t);
      rateBytes += cat(back.filter((f) => f.k === 231)).length;
      const acks = back.filter((f) => f.k === 245);
      if (
        acks.length &&
        kind !== "off" &&
        (kind !== "fail" || i < 48) &&
        (kind !== "recover" || i >= 48)
      ) {
        const bytes = cat(acks);
        ackBytes += bytes.length;
        const result = await tx.step(t + 90, -1, 0, bytes);
        sent.push(...result.frames);
        received.push(...result.frames);
        states.push(result.state);
      }
    }
    const end = await tx.step(count * 100, -2);
    sent.push(...end.frames);
    received.push(...end.frames);
    return { sent, received, states, ackBytes, rateBytes };
  } finally {
    tx.close();
  }
}
const ok = await flight("ok"),
  off = await flight("off"),
  retry = await flight("retry"),
  late = await flight("late"),
  fail = await flight("fail"),
  recover = await flight("recover");
assert.equal(ok.sent.find((f) => f.n).at, 90);
assert.equal(retry.sent.find((f) => f.n).at, 190);
assert.equal(off.sent.find((f) => f.n).at, 200);
assert.deepEqual(
  off.sent.slice(0, 3).map((f) => f.at),
  [0, 100, 200],
);
assert(ok.states.includes(2) && !ok.states.includes(3));
assert(off.states.includes(3) && !off.states.includes(2));
assert(
  fail.states.indexOf(2) < fail.states.indexOf(3) && fail.states.includes(2),
);
assert(
  recover.states.indexOf(3) < recover.states.indexOf(2) &&
    recover.states.includes(3),
);
for (const { sent } of [ok, off, retry, late, fail, recover]) {
  const raw = cat(sent);
  assert.equal(convert(raw).raw, text);
  assert.equal(convert(raw).timeline, convert(cat(legacy)).timeline);
  assert.equal(decode(raw).unknown, 0);
  assert.equal(
    execFileSync("dist/satelink", ["--messages", "-"], {
      input: raw,
      stdio: ["pipe", "pipe", "pipe"],
    }).toString(),
    text,
  );
}
assert.equal(convert(cat(late.received)).raw, golden(late.received));
for (const [name, frames, up] of [
  ["old", legacy, 0],
  ["ack", ok.sent, ok.ackBytes],
  ["off", off.sent, 0],
]) {
  const delays = [];
  let finish = 0;
  for (const f of frames) {
    finish = Math.max(f.at, finish) + (f.b.length * 10000) / 9600;
    for (let i = 0; i < f.n; i++) delays.push(finish - f.ms - i * 100);
  }
  console.log(
    name,
    "bytes",
    cat(frames).length,
    "ACK",
    up,
    "first/mean/p95",
    delays[0],
    delays.reduce((s, x) => s + x, 0) / delays.length,
    delays.sort((a, b) => a - b)[151],
  );
  for (let i = 0; i < frames.length; i++) {
    const tail = frames.slice(i);
    const expected = golden(tail);
    const r = convert(cat(tail));
    assert.equal(r.raw, tail.some((f) => !f.n) ? expected : "");
    assert.equal(convert(cat(tail), { schemas }).raw, expected);
  }
  for (const blackout of [300, 2000, 5000, 10000]) {
    const kept = frames.filter((f) => f.at >= blackout);
    const r = convert(cat(kept));
    const first = kept.find((f) => !f.n);
    assert.equal(r.raw, first ? golden(kept) : "");
    console.log("join", name, blackout, first?.at, r.custom);
  }
  for (const loss of [0, 0.1, 0.3, 0.5, 0.8]) {
    let cold = 0,
      warm = 0;
    for (let t = 0; t < 100; t++) {
      let seed = 1729 + t * 9871;
      // Select the measured startup path causally. A missing announcement
      // cannot produce an ACK. After attempt three forward scheduling is
      // independent of the reverse link.
      const keep = () =>
        (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 >=
        loss;
      let path = frames;
      if (name === "ack") {
        if (!keep()) path = keep() ? retry.sent : off.sent;
        seed = 1729 + t * 9871;
      }
      const kept = path.filter(keep);
      if (!kept.length) continue;
      const coldReport = convert(cat(kept)),
        warmReport = convert(cat(kept), { schemas });
      assert.equal(warmReport.raw, golden(kept));
      assert.equal(
        coldReport.raw,
        kept.some((f) => !f.n) ? warmReport.raw : "",
      );
      cold += coldReport.custom;
      warm += warmReport.custom;
    }
    console.log(name, loss, cold, warm);
  }
}
for (const kind of ["ok", "off"]) {
  const { sent, ackBytes, rateBytes } = await flight(kind, 1800);
  assert.equal(convert(cat(sent)).custom, 1800);
  console.log(
    "180s",
    kind,
    cat(sent).length,
    ackBytes,
    "rate reports if enabled",
    rateBytes,
  );
}
const tx = radio();
try {
  const link = await feedback(wasm);
  const start = await tx.step(0, 8, 0);
  const map = start.frames[0].b;
  const broken = Buffer.from(map);
  broken[30] ^= 1;
  assert.equal(link(broken, 0).length, 0);
  assert.equal(link(map.subarray(0, 10), 1).length, 0);
  const ack = Buffer.from(link(map.subarray(10), 2));
  assert.equal(ack.length, 29);
  assert.equal(ack[3], 245);
  const bad = Buffer.from(ack);
  bad[20] ^= 1;
  assert.equal((await tx.step(10, -1, 0, bad)).state, 1);
  assert.equal((await tx.step(30, -1, 0, ack.subarray(0, 13))).state, 1);
  const accepted = await tx.step(60, -1, 0, ack.subarray(13));
  assert.equal(accepted.state, 2);
  assert.equal(accepted.frames[0].ms, 0);
  const change = await tx.step(100, 0, 1);
  assert.equal(change.frames[0].k, 244);
  assert.equal((await tx.step(130, -1, 0, ack)).state, 1);
  const second = Buffer.from(link(cat(change.frames), 140));
  assert.equal((await tx.step(150, -1, 0, second)).state, 2);
  await tx.step(200, -3, 77);
  const restart = await tx.step(210, 8, 0);
  assert.equal(restart.frames[0].b.readUInt32LE(5), 77);
  assert.equal((await tx.step(220, -1, 0, ack)).state, 1);
  assert.equal((await tx.step(410)).state, 3);
} finally {
  tx.close();
}
fs.writeFileSync("dist/sync.bin", cat(off.sent));
console.log("Flight / WASM schema handshake OK");

// A Print-only port cannot read even one byte. Exercise all custom workloads.
for (const id of [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
  const args = [String(id), "1"];
  const legacyReport = convert(execFileSync("dist/fixture", args));
  const bytes = execFileSync("dist/sync-print", args);
  const r = convert(bytes);
  assert.equal(r.raw, legacyReport.raw);
  assert.equal(r.timeline, legacyReport.timeline);
  assert.equal(r.custom, 160);
  assert.equal(r.invalid, 0);
  if (id === 0) fs.writeFileSync("dist/custom-sync.bin", bytes);
}
