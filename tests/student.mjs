import fs from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { feedback, messages } from "../station/client.mjs";
import { cat, split } from "./radio.mjs";

const wasm = fs.readFileSync("dist/satelink.wasm");
const decode = await messages(wasm);
const station = await feedback(wasm);
const run = (flag, input = Buffer.alloc(0)) =>
  execFileSync("dist/student-" + flag, [], { input });
const text = run(0).toString();
assert.equal(text, "$Science,26.31,1013.2,65.42\r\n".repeat(1800));

// No return path at boot. Feed the real receiver's ACK on the next run.
const oneWay = run(1);
assert.equal(decode(oneWay).raw, text);
const first = split(oneWay)[0];
assert.equal(first.k, 244);
const ack = station(first.b, 0);
assert.equal(ack[3], 245);
const steady = run(1, ack);
const frames = split(steady);
assert.equal(decode(steady).raw, text);
assert.equal(frames.filter((f) => f.k === 244).length, 1);
assert.deepEqual(
  frames.filter((f) => f.k >= 248).map((f) => f.k),
  [253, 253],
);

// A new receiver joins without a saved map. Lose the first inline fragment.
const late = frames.filter((f) => f.ms >= 5000);
const before = late.slice(
  0,
  late.findIndex((f) => f.k === 253),
);
assert(decode(cat(before)).pending > 0);
const afterLoss = late.filter((_, i) => i !== before.length);
const result = decode(cat(afterLoss));
assert.equal(result.pending, 0);
assert.equal(
  result.custom,
  afterLoss.reduce((n, f) => n + f.n, 0),
);
assert.equal(result.raw, text.slice(-result.raw.length));
console.log(
  "AutoMessage single flag, boot fallback, late join and loss OK",
  result.custom,
);
