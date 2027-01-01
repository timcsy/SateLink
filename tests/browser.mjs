import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import fs from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const browser = await chromium.launch(
  process.env.CHROME ? { channel: "chrome" } : {},
);
try {
  const page = await browser.newPage({ offline: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(pathToFileURL("dist/SateLink.html").href);
  await page.waitForSelector(".hit", { timeout: 4000 });
  assert.equal(await page.locator(".hit").count(), 40);
  assert.match(await page.innerText("#event"), /20\/20/);
  console.log(await page.innerText("#event"));
  await page.click("#late");
  assert.match(await page.innerText("#event"), /200 筆/);
  await page.setInputFiles("#file", "dist/full.bin");
  await page.waitForFunction(() =>
    document.querySelector("#name").textContent.includes("full.bin"),
  );
  for (const size of [1200, 390]) {
    await page.setViewportSize({ width: size, height: 900 });
    assert.ok(
      await page.evaluate(() => document.body.scrollWidth <= innerWidth),
    );
  }
  const download = page.waitForEvent("download");
  await page.click("#raw");
  assert.deepEqual(
    fs.readFileSync(await (await download).path()),
    fs.readFileSync("dist/full.bin"),
  );
  await page.selectOption("#format", { index: 1 });
  await page.setInputFiles("#file", {
    name: "temp.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("SENSOR,1,TEMP,-0.05\r\nSENSOR,2,TEMP,NA\r\n"),
  });
  await page.waitForFunction(() =>
    document.querySelector("#note").textContent.includes("有效 1 / 2"),
  );
  await page.selectOption("#format", { index: 0 });
  await page.evaluate((base64) => {
    const data = Uint8Array.from(atob(base64), (x) => x.charCodeAt(0));
    const port = {
      open: async () => {},
      close: async () => {},
      readable: new ReadableStream({
        start(c) {
          for (let i = 0; i < data.length; i += 71)
            c.enqueue(data.slice(i, i + 71));
          c.close();
        },
      }),
    };
    Object.defineProperty(navigator, "serial", {
      value: { requestPort: async () => port },
      configurable: true,
    });
  }, fs.readFileSync("dist/sparse.bin").toString("base64"));
  await page.click("#serial");
  await page.waitForFunction(() =>
    document.querySelector("#event").textContent.includes("20 筆"),
  );

  assert.deepEqual(errors, []);
  console.log("Offline browser OK");
} finally {
  await browser.close();
}
