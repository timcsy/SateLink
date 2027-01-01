// Compare by field so a change in one mode is easy to locate.
import fs from "node:fs";
const host = ["compression", "schedule", "runs", "holdoff", "summary"];
const files = process.argv.includes("--host")
  ? host
  : [...host, "avr", "cores"];
let changes = 0;
for (const file of files) {
  const read = (dir) =>
    fs
      .readFileSync(dir + "/" + file + ".csv", "utf8")
      .trim()
      .split("\n")
      .map((x) => x.split(","));
  const baseline = read("knowledge/replay"),
    current = read("dist/research");
  const before = changes;
  for (let i = 0; i < Math.max(baseline.length, current.length); i++) {
    const a = baseline[i] ?? [],
      b = current[i] ?? [];
    for (let j = 0; j < Math.max(a.length, b.length); j++) {
      if (a[j] === b[j]) continue;
      if (changes - before < 5)
        console.log(file, "line", i + 1, baseline[0][j], a[j], "->", b[j]);
      changes++;
    }
  }
  console.log(
    file,
    current.length - 1,
    "rows,",
    changes - before,
    "changed fields",
  );
}
if (changes) process.exitCode = 1;
