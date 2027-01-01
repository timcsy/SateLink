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
  const save = async (id, page = p) => {
    const pending = page.waitForEvent("download");
    await page.click("#" + id);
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
  // Isolate late-join downloads from the existing classroom session.
  const late = await browser.newPage();
  late.on("pageerror", (err) => errors.push(err.message));
  await late.goto(p.url());
  await late.waitForSelector(".hit");
  for (const mode of [1, 2, 3]) {
    const file = "join-" + mode + ".bin";
    await late.setInputFiles("#file", "dist/" + file);
    await late.waitForFunction(
      (name) => document.querySelector("#name").textContent === name,
      file,
    );
    const received = fs.readFileSync("dist/" + file);
    const restored = convert(received).raw;
    assert(restored.startsWith("$Science,"));
    assert.equal((await save("msgDownload", late)).toString(), restored);
    assert.deepEqual(await save("raw", late), received);
  }
  const adc = fs.readFileSync("dist/for/adc.bin");
  await late.setInputFiles("#file", "dist/for/adc.bin");
  await late.waitForFunction(() =>
    document.querySelector("#msgCount").textContent.includes("自訂 1800"),
  );
  assert.equal((await save("msgDownload", late)).toString(), convert(adc).raw);
  await late.close();
  await p.setViewportSize({ width: 390, height: 844 });
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.click("#customDemo");
  assert.match(
    await p.innerText("#messagePreview"),
    /Science,26.31,1013.2,65.42/,
  );
  await p.setInputFiles("#file", "dist/custom.bin");
  await p.waitForFunction(() =>
    document.querySelector("#msgCount").textContent.includes("自訂 160"),
  );
  const custom = "$Science,26.31,1013.2,65.42\r\n".repeat(160);
  assert.equal((await save("msgDownload")).toString(), custom);
  assert.equal(await p.isVisible("#saveFormats"), false);
  await p.click("#formatTools summary");
  const buffer = await save("saveFormats");
  await p.setInputFiles("#file", "dist/bare.bin");
  await p.waitForFunction(() =>
    document.querySelector("#msgCount").textContent.includes("等待格式 160"),
  );
  assert(await p.isDisabled("#msgDownload"));
  await p.setInputFiles("#loadFormats", {
    name: "schemas.json",
    mimeType: "application/json",
    buffer,
  });
  await p.waitForFunction(
    () => !document.querySelector("#msgDownload").disabled,
  );
  assert.equal((await save("msgDownload")).toString(), custom);
  await p.click("#clearFormats");
  assert(await p.isDisabled("#msgDownload"));
  await p.selectOption("#format", { index: 1 });
  assert(await p.isDisabled("#msgDownload"));
  assert.deepEqual(errors, []);
  console.log(
    "Message demo, ADC isolation, CRLF log, raw bytes, mobile and text mode OK",
  );
} finally {
  await browser.close();
}
