import fs from "node:fs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { feedback, station } from "../../station/client.mjs";
process.chdir("dist/research");
const wasm = fs.readFileSync("../satelink.wasm"),
  decode = await station(wasm),
  link = await feedback(wasm);
const input = fs.readFileSync("source.bin");
function frames(buf, fn) {
  for (let i = 0; i < buf.length;) {
    const end = i + 21 + buf.readUInt16LE(i + 17);
    assert(end <= buf.length);
    fn(buf.subarray(i, end));
    i = end;
  }
}
const rows = (buf) => {
  const result = decode(buf);
  assert.equal(result.errors + result.skipped, 0);
  return result.csv.trim().split("\n").slice(1);
};
const truth = new Map(),
  sizes = new Map();
let eventN = 0;
for (const row of rows(input)) {
  const [, t, k] = row.split(",").map(Number);
  const bin = k >= 4 ? Math.floor((t - 25410) / 1000) : -1;
  const event = bin >= 0 && bin < 20;
  eventN += +event;
  truth.set(row, { k, t, bin, event });
}
assert.equal(eventN, 1500);
assert.equal(truth.size, 20060);
frames(input, (f) => sizes.set(f[19] * 1e7 + f.readUInt32LE(13), f.length));
const modes = [9, 0, 7, 23, 55, 119, 247, 759, 1783, 5879];
const jobs = [];
function add(group, rate, loss, gap, start, reverse, seed, options) {
  for (const mode of options)
    jobs.push({ group, rate, loss, gap, start, reverse, seed, mode });
}
for (const rate of [384, 768, 1536, 0])
  for (const loss of [0, 10, 30])
    for (const gap of [0, 20, 60])
      for (const reverse of [0, 100])
        for (const seed of loss ? [11, 29, 47] : [11])
          add(
            "grid",
            rate,
            loss,
            gap,
            25400,
            reverse,
            seed,
            reverse ? modes.slice(2) : modes,
          );
for (const reverse of [10, 30, 101, 102, 103])
  for (const seed of [11, 29, 47])
    add("return", 768, 10, 20, 25400, reverse, seed, modes.slice(2));
let rnd = 12345;
function pick(n) {
  rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0;
  return (rnd >>> 8) % n;
}
for (const seed of [11, 29, 47])
  add("ablation", 768, 10, 20, 25400, 0, seed, [8, 1, 2, 4]);
for (const loss of [0, 10, 30]) add("low", 192, loss, 0, 25400, 0, 11, [9, 0]);
const rates = [384, 768, 1536, 0];
for (const [group, scenario, offset] of [
  ["dev", 130013, 20],
  ["holdout", 130014, 30],
  ["long", 140042, 40],
]) {
  rnd = scenario;
  const long = group === "long";
  for (const [min, max] of long
    ? [
        [61, 90],
        [91, 110],
        [111, 130],
      ]
    : [
        [1, 30],
        [31, 60],
        [61, 90],
        [91, 110],
      ])
    for (const loss of [0, 10, 20, 30])
      for (let i = 0; i < (long ? 12 : 10); i++) {
        const rate = rates[pick(4)],
          gap = min + pick(max - min + 1),
          start = pick(long ? 241 - max : 131);
        add(
          group,
          rate,
          loss,
          gap,
          start * 1000,
          100,
          offset + i,
          long ? [759, 3831, 1783, 5879] : [247, 759, 1783],
        );
      }
}
rnd = 150015;
for (let i = 0; i < 100; i++) {
  const start = 31 + pick(209);
  add(
    "cut",
    rates[pick(3)],
    pick(4) * 10,
    240 - start,
    start * 1000,
    100,
    i + 100,
    [1783, 5879],
  );
}
for (const start of [130, 160, 190])
  for (const loss of [10, 30])
    for (const seed of [1, 2, 3, 4])
      add(
        "late",
        768,
        loss,
        240 - start,
        start * 1000,
        100,
        seed,
        [759, 3831, 1783, 5879],
      );
for (const cut of [46, 90, 130, 240])
  add("example", 768, 0, 240 - cut, cut * 1000, 100, 11, [1783, 5879]);
// Paired holdoff experiment. Use different output names to retain both cohorts.
const sensitivity = process.env.SL_HOLDOFF === "1";
if (sensitivity) {
  jobs.length = 0;
  for (const [loss, gap] of [
    [10, 20],
    [15, 40],
    [30, 60],
    [20, 90],
  ])
    for (let seed = 4; seed <= 13; seed++)
      add(
        "fixed" + gap,
        768,
        loss,
        gap,
        25400,
        100,
        seed,
        [55, 119, 247, 503, 759, 1783, 5879],
      );
}
const prefix = sensitivity ? "h" : "w";
const worker = Number(process.argv[2]),
  workers = Number(process.argv[3]);
if (!workers) {
  // Workers have separate temporary journals and receiver state.
  const children = Array.from({ length: 4 }, (_, i) =>
    spawn(process.execPath, [process.argv[1], i, 4], {
      cwd: "../..",
      stdio: "inherit",
    }),
  );
  await Promise.all(
    children.map(async (child) =>
      assert.equal((await once(child, "close"))[0], 0),
    ),
  );
  const results = jobs.map((_, i) =>
    JSON.parse(fs.readFileSync(prefix + (i % 4) + "/" + i + ".json")),
  );
  fs.writeFileSync(
    sensitivity ? "holdoff.csv" : "runs.csv",
    [Object.keys(results[0]), ...results.map(Object.values)].join("\n") + "\n",
  );
  console.log(results.length, "transmissions verified");
  for (let i = 0; i < results.length; i++)
    fs.unlinkSync(prefix + (i % 4) + "/" + i + ".json");
  process.exit(0);
}
const cwd = prefix + worker;
fs.mkdirSync(cwd, { recursive: true });
fs.writeFileSync(cwd + "/source.bin", input);
for (let ix = worker; ix < jobs.length; ix += workers) {
  const job = jobs[ix],
    { rate, loss, gap, start, reverse, seed, mode } = job;
  const proc = spawn("../radio", [rate, loss, gap, mode, seed, start], {
    cwd,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const done = once(proc, "close");
  let t = 0,
    up = 0,
    left = Buffer.alloc(0);
  rnd = seed;
  for await (const chunk of proc.stdout) {
    left = Buffer.concat([left, chunk]);
    while (
      t < 240000 &&
      left.length >= 4 &&
      left.length >= 4 + left.readUInt32LE()
    ) {
      const end = 4 + left.readUInt32LE();
      const response = Buffer.from(link(left.subarray(4, end), t, t === 0));
      left = left.subarray(end);
      const parts = [Buffer.alloc(4)];
      if (mode !== 0 && mode !== 9)
        frames(response, (f) => {
          if (mode <= 8 && f[3] !== 231) return;
          up += f.length;
          const mute = t >= 60000 && t < 120000;
          if (
            reverse <= 100
              ? pick(100) < reverse
              : reverse === 101
                ? mute
                : f[3] === 233 && (reverse === 102 || mute)
          )
            return;
          parts.push(f);
        });
      const reply = Buffer.concat(parts);
      reply.writeUInt32LE(reply.length - 4);
      proc.stdin.write(reply);
      t += 500;
    }
  }
  assert.equal((await done)[0], 0);
  assert.equal(t, 240000);
  const [
    inventory,
    pages,
    ack,
    asked,
    retry,
    abandoned,
    tx,
    rx,
    blocked,
    lost,
    parity,
    copies,
    replay,
    p95,
  ] = left.toString().trim().split(/\s+/).map(Number);
  const [repeat, packets, reads] = fs
    .readFileSync(cwd + "/cost.csv", "utf8")
    .trim()
    .split(",")
    .map(Number);
  const buf = fs.readFileSync(cwd + "/received.bin");
  assert.equal(buf.length, rx);
  const gps = new Set();
  frames(buf, (f) => {
    if (f[3] === 228 && f[19] === 1) gps.add(f.readUInt32LE(13));
    if (f[3] === 229 && [3, 4].includes(f[19])) {
      const stamp = f.readUInt32LE(f[19] === 3 ? 33 : 24);
      if (f.readUInt32LE(13) - stamp <= 1000) gps.add(stamp);
    }
  });
  let useful = 0,
    event = 0,
    core = 0;
  const bins = Array(20).fill(0);
  const received = rows(buf);
  const seen = new Set(received);
  assert.equal(seen.size, received.length);
  for (const row of seen) {
    const v = truth.get(row);
    assert(v, row);
    useful += sizes.get(v.k * 1e7 + v.t) || 0;
    if (v.event) {
      event++;
      bins[v.bin] |= 1 << (v.k - 4);
      if (v.t >= 28910 && v.t < 31910) core++;
    }
  }
  const coverage = bins.filter((x) => x === 3).length;
  const outline = +(coverage >= 16 && bins.slice(4, 7).every((x) => x === 3));
  assert(gps.size <= 59 && useful <= tx && event <= 1500 && core <= 225);
  const result = {
    ...job,
    event,
    core,
    coverage,
    outline,
    complete: +(event === 1500),
    gps: gps.size * 4,
    efficiency: (100 * useful) / (tx + up),
    samples: seen.size,
    tx,
    up,
    rx,
    repeat,
    packets,
    reads,
    inventory,
    pages,
    ack,
    asked,
    retry,
    abandoned,
    blocked,
    lost,
    parity,
    copies,
    replay,
    p95,
  };
  fs.writeFileSync(cwd + "/" + ix + ".json", JSON.stringify(result));
  if (ix % 200 === 0) console.log(ix, jobs.length);
}
