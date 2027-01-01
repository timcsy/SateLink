import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const browser = await chromium.launch(
  process.env.CHROME ? { channel: "chrome" } : {},
);
const url = pathToFileURL("knowledge/lab.html").href;
try {
  for (const width of [1260, 390]) {
    const phone = width === 390;
    const page = await browser.newPage({
      viewport: { width, height: 780 },
      offline: true,
      hasTouch: phone,
    });
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url);
    const text = page.locator("#text");
    const check = async () =>
      assert(
        await page.evaluate(
          () =>
            document.body.scrollWidth <= innerWidth &&
            document.querySelector("#feed").scrollWidth <=
              document.querySelector("#feed").clientWidth,
        ),
      );
    const submit = async () => {
      if (phone) {
        await page.tap("#accept");
        await page.tap("#send");
      } else {
        await text.press("Tab");
        assert(await text.inputValue());
        await text.press("Enter");
      }
    };
    assert.equal(await page.locator("nav button").count(), 9);
    await check();
    if (!phone) {
      await text.fill("我想先");
      await text.press("Tab");
      assert.match(await text.inputValue(), /三筆/);
      await text.press("Shift+Enter");
      await text.pressSequentially("<b>test</b>");
      await text.press("Enter");
      assert.equal(await page.locator(".user b").count(), 0);
    } else {
      await page.tap(".choice button:nth-child(2)");
      await submit();
    }
    await page.fill("#temp", "327.68");
    assert(await page.isDisabled("#accept"));
    await page.fill("#temp", "-0.05");
    await submit();
    assert.match(await page.innerText("#round1"), /FB FF/);
    await page.reload();
    assert.equal(await page.innerText("#count"), "2 / 18");
    for (let i = 2; i < 18; i++) {
      if (phone) await page.locator(".choice button").last().tap();
      if (i === 15) await page.locator(".choice button").nth(2).click();
      await submit();
      await check();
      assert(!(await page.innerText("#thread")).includes("undefined"));
    }
    assert.match(await page.innerText("#round15"), /1,415/);
    assert(await page.isVisible("#finish"));
    await page.click("#undo");
    assert.equal(await page.innerText("#count"), "17 / 18");
    await page
      .locator(".choice button")
      .nth(phone ? 0 : 1)
      .click();
    await submit();
    await page.click("#review");
    await page.fill("#notes", "我改變了決定，因為 85 筆仍然缺失。");
    await page.reload();
    assert.match(await page.inputValue("#notes"), /85 筆/);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#export"),
    ]);
    const md = fs.readFileSync(await download.path(), "utf8");
    assert(
      md.includes("18 / 18") &&
        md.includes("FB FF") &&
        md.includes("71.37%") &&
        md.includes("85 筆仍然缺失"),
    );
    if (phone) await page.tap("#menu");
    await page.locator("nav button").first().click();
    assert(await page.isVisible("#latest"));
    await page.click("#latest");
    if (phone) await page.tap("#menu");
    page.once("dialog", (d) => d.accept());
    await page.click("#reset");
    assert.equal(await page.innerText("#count"), "0 / 18");
    assert.deepEqual(errors, []);
    console.log("Offline conversation OK", width);
    await page.close();
  }
} finally {
  await browser.close();
}
