import fs from "node:fs";
fs.mkdirSync("dist", { recursive: true });
let page = fs.readFileSync("station/index.html", "utf8");
page = page.replace(/import .*client.mjs.*;/, () =>
  fs.readFileSync("station/client.mjs", "utf8"),
);
for (const [key, file] of Object.entries({
  WASM: "station/target/wasm32-unknown-unknown/release/satelink.wasm",
  CUSTOM: "dist/custom-sync.bin",
  MESSAGES: "dist/messages.bin",
  EARLY: "dist/sparse.bin",
  LATE: "dist/full.bin",
}))
  page = page.replace(
    "@" + key + "@",
    fs.readFileSync(file).toString("base64"),
  );
fs.writeFileSync("dist/SateLink.html", page);
