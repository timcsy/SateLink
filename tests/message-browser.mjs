import fs from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { messages } from "../station/client.mjs";
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const browser = await chromium.launch(
  process.env.CHROME ? { channel: "chrome" } : {},
);
try {
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  p.setDefaultTimeout(12000);
  const base = process.env.SITE_URL;
  await p.goto(
    base
      ? new URL("station.html", base).href
      : pathToFileURL("dist/SateLink.html").href,
  );
  const convert = await messages(fs.readFileSync("dist/satelink.wasm"));
  const sample = fs.readFileSync("dist/messages.bin");
  const cal = Array(7).fill([0.0025, 0]);
  const save = async (id) => {
    const pending = p.waitForEvent("download");
    await p.click("#" + id);
    const f = await pending;
    if (id === "msgDownload")
      assert.equal(f.suggestedFilename(), "SerialPortRx.log");
    return fs.readFileSync(await f.path());
  };
  await p.click("#msgDemo");
  await p.selectOption("#msgRate", "5");
  const expected = convert(sample, { interval: 5, calibration: cal }).raw;
  assert.equal((await save("msgDownload")).toString(), expected);
  assert.deepEqual(await save("raw"), sample);
  await p.setInputFiles("#file", "dist/messages.bin");
  await p.waitForFunction(
    () => document.querySelector("#name").textContent === "messages.bin",
  );
  assert.doesNotMatch(await p.innerText("#messagePreview"), /\$ADC/);
  await p.click("#messageBox summary");
  await p.fill("#msgCal", cal.map((x) => x.join(",")).join("\n"));
  assert.equal((await save("msgDownload")).toString(), expected);
  await p.fill("#msgCal", "0.0025,0");
  assert(await p.isDisabled("#msgDownload"));
  await p.fill("#msgCal", "");
  await p.setViewportSize({ width: 390, height: 844 });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.selectOption("#format", { index: 1 });
  assert(await p.isDisabled("#msgDownload"));
  assert.deepEqual(errors, []);
  console.log(
    "Message demo, ADC isolation, CRLF log, raw bytes, mobile and text mode OK",
  );
} finally {
  await browser.close();
}
