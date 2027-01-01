import fs from "node:fs";
import assert from "node:assert/strict";
import { station } from "../station/client.mjs";
import { pathToFileURL } from "node:url";
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const browser = await chromium.launch(
  process.env.CHROME ? { channel: "chrome" } : {},
);
const decode = await station(fs.readFileSync("dist/satelink.wasm"));
const base = process.env.SITE_URL || pathToFileURL("dist/web/index.html").href;
try {
  for (const width of [1280, 390]) {
    const p = await browser.newPage({ viewport: { width, height: 850 } });
    p.setDefaultTimeout(12000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(base);
    async function visit(key) {
      await p.locator('nav a[href="#' + key + '"]').click();
      await p.waitForSelector("#" + key);
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        key,
      );
    }
    await visit("guide");
    const radio = p.locator('[data-code="RadioTemperature"]');
    await radio.locator("select").selectOption("1");
    assert.equal(await radio.locator("pre").textContent(),
      fs.readFileSync("site/RadioTemperature/RadioTemperature.ino", "utf8")
        .replace("#define BINARY_MODE 0", "#define BINARY_MODE 1"));
    const basic = p.locator('[data-code="TelemetryBasic"]').first();
    await basic.locator("select").selectOption("1");
    assert.match(await basic.locator("pre").textContent(), /BINARY_MODE 1/);
    assert((await basic.locator(".cpp-keyword").count()) > 0);
    const expected = fs
      .readFileSync(
        "arduino/SateLink/examples/TelemetryBasic/TelemetryBasic.ino",
        "utf8",
      )
      .replace("#define BINARY_MODE 0", "#define BINARY_MODE 1");
    const [ino] = await Promise.all([
      p.waitForEvent("download"),
      basic.locator("button").last().click(),
    ]);
    assert.equal(fs.readFileSync(await ino.path(), "utf8"), expected);
    await p.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (t) => {
            window.copied = t;
          },
        },
        configurable: true,
      }),
    );
    await basic.locator("button").first().click();
    assert.equal(await p.evaluate(() => window.copied), expected);
    if (process.env.CHROME) {
      await p.locator("#guide .play").first().click();
      await p.waitForFunction(
        () => document.querySelector("#guide video").currentTime > 0,
      );
      assert.equal(
        await p
          .locator("#guide video")
          .first()
          .evaluate((v) => v.muted),
        false,
      );
    }
    await visit("tutorial");
    const names = await p.locator("#example option").allTextContents();
    assert.equal(names.length, 13);
    assert(names.includes("AutoMessage"));
    for (const name of names) {
      await p.selectOption("#example", name);
      assert.equal(
        await p.textContent("#library pre"),
        fs.readFileSync(
          "arduino/SateLink/examples/" + name + "/" + name + ".ino",
          "utf8",
        ),
      );
    }
    for (const v of ["26.31", "-0.05", "0", "NA", "327.67", "-327.68"]) {
      await p.fill("#temp", v);
      const bytes = await p
        .locator("#bytes button")
        .evaluateAll((a) => a.map((b) => parseInt(b.lastChild.data, 16)));
      assert.equal(bytes.length, 24);
      const r = decode(Uint8Array.from(bytes));
      assert.equal(r.frames, 1);
      assert.equal(r.errors, 0);
      const row = r.csv.trim().split("\n")[1].split(",");
      assert.equal(row[4], v === "NA" ? "4" : "1");
      if (v !== "NA") assert.equal(Number(row[5]), Math.round(Number(v) * 100));
      assert.equal(
        decode(
          new TextEncoder().encode((await p.innerText("#ascii")) + "\r\n"),
          "text",
        ).frames,
        1,
      );
    }
    await p.fill("#temp", "327.68");
    assert(await p.isDisabled("#bin"));
    await p.click('[data-temp="-0.05"]');
    const [file] = await Promise.all([
      p.waitForEvent("download"),
      p.click("#bin"),
    ]);
    assert.equal(fs.statSync(await file.path()).size, 24);
    await p.locator("#n").fill("16");
    assert.match(await p.innerText("#wait"), /15.000/);
    await visit("reference");
    assert.equal(await p.locator("#fields tr").count(), 11);
    await visit("station");
    const s = p.frameLocator("#station iframe");
    await s.locator(".hit").first().waitFor();
    await s.locator("#file").setInputFiles({
      name: "temperature.bin",
      mimeType: "application/octet-stream",
      buffer: fs.readFileSync(await file.path()),
    });
    await s
      .locator("#name")
      .filter({ hasText: /temperature/ })
      .waitFor();
    assert.match(await s.locator("#latest").innerText(), /-0.05 °C/);
    await visit("development");
    const d = p.frameLocator("#development iframe");
    await d.locator("#empty button").click();
    await d.locator("#source .cpp-keyword").first().waitFor();
    await d.locator("#closeFile").click();
    await d.locator("#accept").click();
    await d.locator("#send").click();
    await d.locator("#skip").click();
    await d.locator("#round0").waitFor();
    await visit("guide");
    if (process.env.CHROME) {
      const videos = await p.locator("video").all();
      assert.equal(videos.length, 4);
      for (const [i, video] of videos.entries()) {
        await video.evaluate(async (v) => {
          v.muted = true;
          await v.play();
          v.pause();
        });
        assert.equal(
          await video.evaluate((v) => Math.round(v.duration)),
          [20, 40, 30, 20][i],
        );
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      width,
      "OK: Arduino examples, signed values, flags, station import, development, media",
    );
    await p.close();
  }
} finally {
  await browser.close();
}
