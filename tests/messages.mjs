import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { messages } from "../station/client.mjs";
const convert = await messages(fs.readFileSync("dist/satelink.wasm"));
const bytes = fs.readFileSync("dist/messages.bin");
const calibration = Array(7).fill([0.0025, 0]);
const output = convert(bytes, { calibration });
assert.deepEqual(output.counts, [6, 6, 6]);
assert(
  output.raw.startsWith(
    "$Temp,26.31\r\n$ADC,2.50,2.75,3.00,3.25,3.50,3.75,4.00\r\n$GPGGA,100000.00,2400.0000,N,12100.0000,E,1,09,0.9,120.0,M,,M,,*74\r\n",
  ),
);
assert.deepEqual(convert(bytes).counts, [6, 0, 6]);
assert.equal(convert(bytes).adc_missing, true);
assert.deepEqual(convert(bytes, { temp: 19, calibration }).counts, [0, 6, 6]);
for (const interval of [0, 1, 2, 5, 10, 30, 60]) {
  const report = convert(bytes, { interval, calibration });
  const n = Math.ceil(6 / (interval || 1));
  assert.deepEqual(report.counts, [n, n, n]);
  const cli = execFileSync(
    "dist/satelink",
    [
      "--messages",
      "--interval",
      String(interval),
      "--calibration",
      JSON.stringify(calibration),
      "-",
    ],
    { input: bytes, stdio: ["pipe", "pipe", "pipe"] },
  );
  assert.equal(cli.toString(), report.raw);
  assert.equal(report.parts.join(""), report.raw);
  for (const line of report.raw
    .trimEnd()
    .split("\r\n")
    .filter((s) => s.startsWith("$GPGGA"))) {
    const [body, check] = line.slice(1).split("*");
    assert.equal(
      [...body].reduce((n, x) => n ^ x.charCodeAt(0), 0),
      parseInt(check, 16),
    );
  }
}
const temp = fs.readFileSync("site/temperature.bin");
assert.equal(convert(temp).raw, "$Temp,26.31\r\n".repeat(4));
assert.equal(convert(temp, { interval: 1 }).raw, "$Temp,26.31\r\n".repeat(3));
assert.throws(() => convert(bytes, { interval: 4 }));
assert.throws(() => convert(Buffer.concat([temp, bytes])));
assert.throws(() => convert(fs.readFileSync("dist/full.bin")));
const bad = Buffer.from(temp);
bad[19] ^= 1;
assert.equal(convert(bad).raw, "$Temp,26.31\r\n".repeat(3));
assert.equal(convert(Buffer.concat([temp, temp])).raw, convert(temp).raw);
console.log(
  "Message CLI/WASM exact, timestamps, GGA, calibration, invalid input and duplicates OK",
);
