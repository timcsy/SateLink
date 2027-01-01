import fs from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import assert from "node:assert/strict";
const out = "dist/research";
const names = fs
  .readFileSync("knowledge/experiments/avr.csv", "utf8")
  .trim()
  .split("\n")
  .slice(-9);
let binary;
let csv = "mode,cycles,flash,ram,cycles_vs_04,flash_vs_04,ram_vs_04\n";
for (const [i, row] of names.entries()) {
  const [, name, ...before] = row.split(",");
  const log = execFileSync(
    "arduino-cli",
    [
      "compile",
      "-b",
      "arduino:avr:uno",
      "--library",
      "arduino/SateLink",
      "--build-property",
      "compiler.cpp.extra_flags=-DCASE=" + i,
      "--output-dir",
      out,
      "tests/research/bench",
    ],
    { encoding: "utf8" },
  );
  const r = spawn("simavr", [
    "-m",
    "atmega328p",
    "-f",
    "16000000",
    out + "/bench.ino.elf",
  ]);
  let output = "";
  for (const stream of [r.stdout, r.stderr])
    stream.on("data", (x) => (output += x));
  const timer = setTimeout(() => r.kill(), 600);
  await new Promise((resolve) => r.once("close", resolve));
  clearTimeout(timer);
  const [, cycles, hex] = output.match(/CYCLES=(\d+) HEX=([0-9A-F]+) END/);
  if ([0, 1, 3, 6].includes(i))
    assert.equal(Buffer.from(hex, "hex").toString(), "PROBE,42,TEMP,26.31\r\n");
  else {
    binary ??= hex;
    assert.equal(hex, binary);
    assert.equal(hex.length, 48);
  }
  const values = [
    cycles,
    log.match(/Sketch uses (\d+)/)[1],
    log.match(/Global variables use (\d+)/)[1],
  ];
  csv +=
    [name, ...values, ...values.map((x, j) => x - before[j])].join(",") + "\n";
  console.log(name, values);
}
fs.writeFileSync(out + "/avr.csv", csv);
