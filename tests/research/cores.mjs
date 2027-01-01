import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import assert from "node:assert/strict";
import { station } from "../../station/client.mjs";
const out = "dist/research";
const decode = await station(fs.readFileSync("dist/satelink.wasm"));
let results = "suite,case,mode,ticks,bytes_or_state,reads,repairs\n";
for (const [name, progress] of [
  ["compression"],
  ["sensor_bench"],
  ["fountain"],
  ["fountain", true],
]) {
  const mega = name === "fountain";
  execFileSync(
    "arduino-cli",
    [
      "compile",
      "-b",
      "arduino:avr:" + (mega ? "mega" : "uno"),
      "--library",
      "arduino/SateLink",
      ...(progress
        ? ["--build-property", "compiler.cpp.extra_flags=-DPROGRESSIVE_BENCH"]
        : []),
      "--output-dir",
      out,
      "tests/research/" + name,
    ],
    { stdio: "inherit" },
  );
  const p = spawn("simavr", [
    "-m",
    mega ? "atmega2560" : "atmega328p",
    "-f",
    "16000000",
    out + "/" + name + ".ino.elf",
  ]);
  let raw = "";
  for (const stream of [p.stdout, p.stderr])
    stream.on("data", (x) => (raw += x));
  const timeout = setTimeout(() => p.kill(), mega ? 15000 : 3000);
  await new Promise((resolve) => p.once("close", resolve));
  clearTimeout(timeout);
  const lines = Array.from(
    raw.matchAll(/(E4|RESULT|SLIDE|LAYER|BLOCK) ([A-F0-9 ]+) END/g),
  );
  assert.equal(
    lines.length,
    mega ? 6 : name === "compression" ? 24 : 2,
    raw.slice(-300),
  );
  for (const [, type, line] of lines) {
    const [a, b, c, d, e, ...rest] = line.split(" ");
    if (type === "BLOCK") {
      const frame = Buffer.from(d, "hex"),
        rows = decode(frame).csv.trim().split("\n").slice(1);
      assert.equal(rows.length, 16);
      let rnd = 123;
      rows.forEach((r, i) => {
        rnd = (rnd * 25173 + 13849) & 65535;
        const v = [
          2600,
          2600 + 5 * i,
          2600 + i * i,
          2597 + (rnd % 7),
          2600 + 5 * i,
          (rnd << 16) >> 16,
        ][a];
        assert.deepEqual(r.split(",").slice(0, 6).map(Number), [
          1,
          i * 100 + (a === "4" ? i % 3 : 0),
          35,
          18,
          1,
          v,
        ]);
      });
      results += [type, a, b, c, frame.length, "", ""].join(",") + "\n";
    } else if (type === "E4") {
      assert.deepEqual([d, e, ...rest].map(Number), [4, 20, 16, 200, 100]);
      results += [type, 4, a, b, c, "", ""].join(",") + "\n";
    } else {
      if (type === "LAYER") assert.equal(+e, progress ? 164 : 144);
      results +=
        [
          type,
          a,
          progress ? "progressive" : "layered",
          b,
          c,
          type === "RESULT" ? "" : d,
          e || "",
        ].join(",") + "\n";
    }
  }
  fs.writeFileSync(out + "/cores.csv", results);
}
