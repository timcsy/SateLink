import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { station } from "../../station/client.mjs";
process.chdir("dist/research");
const decode = await station(fs.readFileSync("../satelink.wasm"));
const noise = () => {
  let x = 12345;
  return (n) => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) >>> 8) % n;
};
function expected(seconds) {
  const rand = noise(),
    rows = [];
  for (let t = 0; t < seconds * 1000; t += 10) {
    const i = Math.floor(t / 1000),
      ts = t + (((t / 10) * 7) % 3),
      q = t % 300000 ? 1 : 4;
    if (t % 1000 === 0)
      rows.push([
        1,
        t,
        1,
        32,
        1,
        1700000000 + i,
        10000000 + i * 11,
        20000000 - i * 7,
        10000 + i,
        i % 79 ? 1 : 0,
        8,
        90,
      ]);
    if (t % 200 === 0) rows.push([1, ts, 2, 33, q, 10000 + t / 100 + rand(5)]);
    if (t % 250 === 0) rows.push([1, ts, 3, 17, q, 100000 - i + rand(7)]);
    const amp = t >= 30410 && t < 33410 ? 300 : 23;
    const axis = () => rand(amp * 2 + 1) - amp;
    if (t % 20 === 0)
      rows.push([1, ts, 4, 48, q, axis(), axis(), 16000 + axis()]);
    if (t % 40 === 0) rows.push([1, ts, 5, 48, q, axis(), axis(), axis()]);
  }
  return rows.map((v) => v.join(","));
}
let csv = "file,count,bytes,old_bytes,difference\n";
function compare(name, truth, old) {
  const path = name + ".bin",
    data = fs.readFileSync(path);
  const native = execFileSync("../satelink", [path], {
    encoding: "utf8",
    maxBuffer: 32e6,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const parsed = decode(data);
  assert.equal(parsed.errors + parsed.skipped, 0);
  assert(native === parsed.csv, name);
  const rows = native.trim().split("\n").slice(1);
  assert.equal(rows.length, truth.length);
  rows.forEach((row, i) =>
    assert.equal(row.replace(/,+$/, ""), truth[i], name + " " + i),
  );
  csv +=
    [
      name,
      truth.length,
      data.length,
      old ?? "",
      old ? data.length - old : "",
    ].join(",") + "\n";
}
const temp = [],
  rand = noise();
for (let i = 0; i <= 1800; i++)
  for (const [s, v] of [
    2000 + i,
    3000 - Math.abs(i - 900),
    2500 + rand(13),
  ].entries())
    temp.push([1, i * 1000, 35, s + 18, 1, v].join(","));
for (const [n, sizes] of [
  [5, [41112, 34516, 35422, 34516]],
  [16, [24006, 12624, 11928, 11913]],
])
  sizes.forEach((b, m) => compare("temp" + n + "-" + m, temp, b));
const sensors = expected(1800);
[6080422, 2362092, 1706108, null, 1758674, 1674049].forEach((b, i) =>
  compare("sensors" + (i - 1), sensors, b ? b - 604822 : null),
);
compare("raw", sensors);
compare("source", expected(236));
const originalTemp = fs.readFileSync("temp16-3.bin");
const damaged = Buffer.from(originalTemp);
damaged[10] ^= 1;
const bad = decode(damaged);
assert.equal(bad.skipped, 21 + originalTemp.readUInt16LE(17));
assert.equal(
  bad.csv,
  decode(originalTemp.subarray(21 + originalTemp.readUInt16LE(17))).csv,
);
assert(
  decode(originalTemp.subarray(0, originalTemp.length - 1)).csv !==
    decode(originalTemp).csv,
);
const edges = [];
let id = 0;
for (let n = 2; n <= 32; n++)
  for (let mode = 0; mode < 4; mode++)
    for (let v = 0; v < 24; v++) {
      id++;
      for (let j = 0; j < n; j++)
        edges.push(
          [
            id,
            (-51 + j * (v + 1) * 10 + (j % 3)) >>> 0,
            35,
            18,
            1,
            v % 3 ? j * j - 200 * v : j % 2 ? -32768 : 32767,
          ].join(","),
        );
    }
compare("edges", edges);
fs.writeFileSync("compression.csv", csv);
console.log(csv);
const original = new Set(sensors);
let schedule = "rate,loss,adaptive,gps_pct,event_pct,received_pct\n";
for (const rate of [192, 384, 768, 1536, 0])
  for (const loss of [0, 10, 30])
    for (const adaptive of [0, 1]) {
      const name = ["schedule", rate, loss, adaptive].join("-");
      const result = decode(fs.readFileSync(name + ".bin"));
      assert.equal(result.errors + result.skipped, 0);
      let gps = 0,
        event = 0;
      const rows = result.csv.trim().split("\n").slice(1);
      assert.equal(new Set(rows).size, rows.length);
      for (const row of rows) {
        assert(original.has(row.replace(/,+$/, "")));
        const [, t, k] = row.split(",", 3).map(Number);
        if (k === 1) gps++;
        if (
          (k === 4 || k === 5) &&
          [30410, 610000, 1480000].some((ms) => t >= ms && t < ms + 15000)
        )
          event++;
      }
      schedule +=
        [
          rate,
          loss,
          adaptive,
          (gps / 18).toFixed(2),
          (event / 33.75).toFixed(2),
          (rows.length / 1530).toFixed(2),
        ].join(",") + "\n";
    }
fs.writeFileSync("schedule.csv", schedule);
