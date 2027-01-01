// Recompute paired results quoted in the offline conversation, without a browser.
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (path) =>
  fs.readFileSync(new URL("../knowledge/" + path, import.meta.url), "utf8");
const html = read("lab.html");
const [header, ...lines] = read("replay/runs.csv").trim().split(/\r?\n/);
const keys = header.split(",");
const groups = new Map();
for (const line of lines) {
  const values = line.split(",");
  const key = values.slice(0, 7).join(",");
  const row = Object.fromEntries(
    keys.map((k, i) => [k, i === 0 ? values[i] : Number(values[i])]),
  );
  if (!groups.has(key)) groups.set(key, new Map());
  assert(!groups.get(key).has(row.mode));
  groups.get(key).set(row.mode, row);
}
function pairs(group, a, b) {
  return [...groups.values()]
    .filter((m) => m.get(a)?.group === group && m.get(a).reverse === 100)
    .map((m) => {
      assert(m.has(b));
      return [m.get(a), m.get(b)];
    });
}
function counts(rows, key = "event") {
  const d = rows.map(([a, b]) => Math.sign(b[key] - a[key]));
  return [1, -1, 0].map((sign) => d.filter((x) => x === sign).length);
}
const h = pairs("holdout", 247, 759);
assert.deepEqual(counts(h), [61, 58, 41]);
const deltas = h.map(([a, b]) => b.event - a.event);
assert.deepEqual(
  [1, -1].map((s) => deltas.reduce((sum, d) => sum + Math.max(0, d * s), 0)),
  [10085, 19350],
);
assert.equal(
  h.filter(([a, b]) => b.event < a.event && b.core > a.core).length,
  27,
);
assert.deepEqual(counts(pairs("grid", 247, 759)), [20, 0, 64]);
assert.deepEqual(counts(pairs("long", 3831, 1783)), [97, 26, 21]);
assert.deepEqual(counts(pairs("long", 1783, 5879)), [42, 99, 3]);
assert.deepEqual(counts(pairs("cut", 1783, 5879)), [84, 11, 5]);
assert.deepEqual(counts(pairs("cut", 1783, 5879), "outline"), [56, 0, 44]);
const num = (n) => n.toLocaleString("en-US");
for (const [a, b] of pairs("example", 1783, 5879)) {
  assert(
    html.includes(
      a.start / 1000 +
        " 秒|" +
        [a, b]
          .map((r) => num(r.event) + " 筆／" + r.coverage + " 秒")
          .join("|"),
    ),
  );
  if (a.start === 130000) assert.equal(b.core, 225);
}
const trials = [...groups.values()]
  .filter((m) => m.get(8)?.group === "ablation")
  .sort((a, b) => a.get(8).seed - b.get(8).seed);
assert.deepEqual(
  [8, 1, 4].map((mode) => trials.map((m) => m.get(mode).event)),
  [
    [111, 120, 16],
    [104, 0, 87],
    [1084, 1130, 1191],
  ],
);
assert.equal(trials[1].get(4).coverage, 20);
for (const phrase of ["10,085 筆", "19,350 筆", "27 場", "59.3%", "68.1%"])
  assert(html.includes(phrase));
const long = pairs("long", 759, 1783);
for (const [i, expected] of ["59.3", "68.1"].entries()) {
  const total = long.reduce((sum, row) => sum + row[i].event - row[i].core, 0);
  assert.equal(((100 * total) / (1275 * long.length)).toFixed(1), expected);
}
console.log("Paired replay evidence OK");
