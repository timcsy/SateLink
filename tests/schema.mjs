import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync as run } from "node:child_process";
import { messages, station } from "../station/client.mjs";
const wasm = fs.readFileSync("dist/satelink.wasm");
const convert = await messages(wasm),
  decode = await station(wasm);
const generate = (i, b) => run("dist/immediate", [String(i), String(b)]);
function frames(buf) {
  const out = [];
  for (let p = 0; p < buf.length;) {
    const n = 21 + buf.readUInt16LE(p + 17);
    out.push(buf.subarray(p, p + n));
    p += n;
  }
  return out;
}
const cat = (arr) => Buffer.concat(arr);
for (const i of [0, 1, 2, 3, 5, 6]) {
  const text = generate(i, 0),
    bin = generate(i, 1);
  const r = convert(bin);
  assert.equal(r.raw, text.toString());
  assert.equal(r.custom, 160);
  assert.equal(r.schemas.length, i === 6 ? 3 : 1);
  const n = frames(bin).filter((f) => f[3] === 240).length;
  if (i === 5) assert.equal(n, 160);
  const result = decode(bin, "binary");
  assert.equal(result.errors + result.unknown, 0);
  assert.equal(result.frames, 160 + n);
  assert.deepEqual(
    run("dist/satelink", ["--messages", "-"], {
      input: bin,
      stdio: ["pipe", "pipe", "pipe"],
    }),
    text,
  );
  console.log(
    "profile",
    i,
    "text",
    text.length / 160,
    "wire",
    bin.length / 160,
    "broadcasts",
    n,
  );
}
const bin = generate(0, 1),
  all = frames(bin),
  schemas = convert(bin).schemas;
const line = "$Science,26.31,1013.2,65.42\r\n";
assert.equal(all.length, 170);
const bare = cat(all.filter((f) => f[3] === 241));
fs.writeFileSync("dist/custom.bin", bin);
fs.writeFileSync("dist/bare.bin", bare);
assert.equal(convert(bare).pending, 160);
assert.equal(convert(bare).raw, "");
assert.equal(convert(bare, { schemas }).raw, line.repeat(160));
assert.throws(() => convert(bare, { schemas: [[1, 2]] }));
assert.equal(convert(cat(all.slice(1, 17))).pending, 16);
assert.equal(convert(cat(all.slice(1, 18))).raw, line.repeat(16));
assert.equal(convert(cat([bin, bin])).custom, 160);
assert.equal(
  convert(cat([all[0], all[1], frames(generate(4, 1))[0]])).raw,
  line + "$Temp,26.31\r\n",
);
const corrupt = Buffer.from(bin);
corrupt[28] ^= 1;
corrupt[all[0].length + 27] ^= 1;
assert.equal(convert(corrupt).raw, line.repeat(159));
for (let i = 0; i < all.length; i++) {
  const tail = all.slice(i);
  const n = tail.filter((f) => f[3] === 241).length;
  assert.equal(
    convert(cat(tail)).custom,
    tail.some((f) => f[3] === 240) ? n : 0,
  );
  assert.equal(convert(cat(tail), { schemas }).custom, n);
}
let seed = 20270101;
function rand() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}
for (const loss of [0, 0.1, 0.3, 0.5, 0.8]) {
  let received = 0,
    restored = 0,
    waiting = 0;
  for (let trial = 0; trial < 100; trial++) {
    const kept = all.filter(() => rand() >= loss);
    const n = kept.filter((f) => f[3] === 241).length;
    const r = convert(cat(kept));
    assert.equal(r.custom + r.pending, n);
    assert.equal(r.raw, line.repeat(r.custom));
    assert.equal(convert(cat(kept), { schemas }).raw, line.repeat(n));
    received += n;
    restored += r.custom;
    waiting += r.pending;
  }
  console.log({ loss, received, restored, waiting });
}
for (const length of [5, 40, 100, 150]) {
  const kept = all.filter((f) => f.readUInt32LE(9) > length);
  const r = convert(cat(kept));
  console.log("blackout ms", length * 100, r.custom, r.pending);
  assert.equal(r.custom + r.pending, 160 - length);
}
