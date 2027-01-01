import fs from "node:fs";
import assert from "node:assert/strict";
process.chdir("dist/research");
const [head, ...body] = fs
  .readFileSync("runs.csv", "utf8")
  .trim()
  .split("\n")
  .map((row) => row.split(","));
assert.equal(body.length, 3490);
const extra = fs
  .readFileSync("holdoff.csv", "utf8")
  .trim()
  .split("\n")
  .map((x) => x.split(","));
assert.deepEqual(extra.shift(), head);
assert.equal(extra.length, 280);
body.push(...extra);
const byGroup = new Map();
for (const row of body) {
  const r = Object.fromEntries(
    head.map((key, i) => [key, i ? Number(row[i]) : row[i]]),
  );
  assert(Object.values(r).slice(1).every(Number.isFinite));
  const key = [
    r.group,
    r.reverse,
    r.mode,
    r.group === "example" ? r.start / 1000 : "",
  ].join(",");
  if (!byGroup.has(key)) byGroup.set(key, []);
  byGroup.get(key).push(r);
}
let csv =
  "group,reverse,mode,cut_s,runs,gps_pct,event_pct,core_pct,efficiency_pct,outline_pct,complete_pct,all_pct,tx_B,repeat_B,reads,up_B\n";
for (const [key, rows] of byGroup) {
  // The zero-loss grid uses one seed, other grid conditions use three.
  const weight = (r) => (r.group === "grid" && r.loss === 0 ? 3 : 1);
  const total = rows.reduce((a, r) => a + weight(r), 0);
  const mean = (k, n = 100) =>
    (
      (100 * rows.reduce((a, r) => a + r[k] * weight(r), 0)) /
      total /
      n
    ).toFixed(2);
  csv +=
    [
      key,
      rows.length,
      mean("gps", 236),
      mean("event", 1500),
      mean("core", 225),
      mean("efficiency"),
      mean("outline", 1),
      mean("complete", 1),
      mean("samples", 20060),
      mean("tx"),
      mean("repeat"),
      mean("reads"),
      mean("up"),
    ].join(",") + "\n";
}
fs.writeFileSync("summary.csv", csv);
console.log(
  csv
    .split("\n")
    .filter((x) => !x.startsWith("return"))
    .join("\n"),
);
