import fs from "node:fs";
import { execFileSync } from "node:child_process";

import assert from "node:assert/strict";
const {
  instance: { exports: m },
} = await WebAssembly.instantiate(
  fs.readFileSync(
    "station/target/wasm32-unknown-unknown/release/satelink.wasm",
  ),
);
function read(bytes) {
  const p = m.input(bytes.length);
  new Uint8Array(m.memory.buffer, p, bytes.length).set(bytes);
  const start = m.run();
  return new TextDecoder().decode(
    new Uint8Array(m.memory.buffer, start, m.size()),
  );
}
for (const path of ["dist/full.bin","dist/sparse.bin"]) {
  const raw = fs.readFileSync(path);
  const rows = read(raw).trim().split("\n").filter(x=>!x.startsWith("#"));
  assert.equal(rows.length,path.includes("full")?401:41);
  assert.equal(
    rows.join("\n") + "\n",
    execFileSync("station/target/release/satelink", [path], {
      encoding: "utf8",
      maxBuffer: 4e6,
    }),
  );
  const corrupt = Buffer.from(raw);
  corrupt[10] ^= 1;
  assert.ok(+read(corrupt).split(",")[2] > 0);
}
const demo = execFileSync("dist/encoder");
const samples = read(demo).trim().split("\n").slice(2);
assert.equal(samples.length, 32);
samples.forEach((line, i) =>
  assert.deepEqual(line.split(",").slice(0, 6).map(Number), [
    42,
    (-500 + i * 100) >>> 0,
    128,
    7,
    i === 17 ? 4 : 1,
    i === 0 ? -2147483648 : i === 1 ? 2147483647 : i * i - 50,
  ]),
);
console.log("Custom ADC • timestamps, flags, full signed range OK");
