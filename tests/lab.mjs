import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const browser = await chromium.launch(
  process.env.CHROME ? { channel: "chrome" } : {},
);
try {
  for (const width of [1260, 390]) {
    const phone = width === 390;
    const page = await browser.newPage({
      viewport: { width, height: 780 },
      offline: true,
      hasTouch: phone,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(30000);
    await page.goto(pathToFileURL("knowledge/lab.html").href);
    const click = (s) => (phone ? page.tap(s) : page.click(s));
    const text = page.locator("#text");
    const accept = () => (phone ? click("#accept") : text.press("Tab"));
    const send = () => (phone ? click("#send") : text.press("Enter"));
    const check = async () =>
      assert(
        await page.evaluate(
          () =>
            document.body.scrollWidth <= innerWidth &&
            document.querySelector("#feed").scrollWidth <=
              document.querySelector("#feed").clientWidth,
        ),
      );
    await check();
    await click("#empty button");
    assert.match(await page.innerText("#source"), /Serial.println/);
    await click("#closeFile");
    if (!phone) await text.fill("我有一塊");
    await accept();
    assert.match(await text.inputValue(), /Arduino/);
    await send();
    assert(await page.isVisible("#waiting"));
    assert.equal(await page.locator(".turn .console").count(), 0);
    await click("#undo");
    assert.equal(await page.locator(".turn").count(), 0);
    await send();
    await page.waitForSelector("#round0 .console");
    await page.waitForSelector("#composer");
    assert.equal(await page.locator(".turn").count(), 1);
    let draft;
    const order = await page.evaluate(() => steps.map((s) => s.id));
    assert.equal(order.length, 33);
    for (let i = 1; i < order.length; i++) {
      const id = order[i];
      if (phone && (await page.isVisible("#alt"))) await click("#alt");
      if (i === 3) {
        await text.fill("把 327.68 °C 編碼");
        await send();
        assert.match(await page.innerText("#hint"), /超出/);
        await text.fill("幫我算 -0.05 °C <b>test</b>");
      } else if (id === 16) {
        await text.fill("停在第 101 秒");
        await send();
        assert.match(await page.innerText("#hint"), /截點/);
        await text.fill("停在第 130 秒");
      } else if (id === "name" && phone)
        await text.fill("我想叫 LinkOut，之後我就用 LinkOut.print。");
      else await accept();
      await send();
      assert(await page.isVisible("#waiting"));
      if (phone) await click("#skip");
      else await page.keyboard.press("Escape");
      await check();
      const turn = page.locator("#round" + i);
      assert.equal(await turn.locator(".user b").count(), 0);
      assert(!(await turn.innerText()).includes("undefined"));
      if (i === 3) {
        assert.match(await turn.innerText(), /FB FF/);
        await page.reload();
        assert.equal(await page.locator(".turn").count(), 4);
      }
      if (id === 16) {
        assert.match(await turn.innerText(), /1,415.*20 秒/);
        assert.match(await turn.innerText(), /85 筆缺口全在外圍/);
      }
      if (id === 14)
        assert.match(
          await turn.innerText(),
          /10,085 筆[\s\S]*19,350 筆[\s\S]*27 場/,
        );
      if (id === "layers")
        assert.match(await turn.innerText(), /59.3%[\s\S]*68.1%/);
      if (id === 1 || id === "helper" || id === "text" || id === 4) {
        await click("#round" + i + " .compare");
        const diff = await page.innerText("#source");
        assert.match(diff, /^--- .+\n\+\+\+ /);
        if (id === 1) assert.match(diff, /\+ .*println\("NA"\)/);
        if (id === 4)
          assert.deepEqual(
            diff.split("\n").filter((line) => /^[+-] /.test(line)),
            ["- #define BINARY_MODE 0", "+ #define BINARY_MODE 1"],
          );
        await click("#closeFile");
      }
      if (id === 6)
        assert.match(
          await turn.locator(".comparison").innerText(),
          /−22,350 B[\s\S]*\+11 秒/,
        );
      if (id === 11)
        assert.match(
          await turn.locator(".comparison").innerText(),
          /\+7.86 個百分點[\s\S]*−13,694 B/,
        );
      if (id === 14)
        assert.match(
          await turn.locator(".comparison .cost").innerText(),
          /−3.86 個百分點/,
        );
      if (id === 14)
        assert.match(
          await turn.locator(".comparison .gain").innerText(),
          /\+8.59 個百分點/,
        );
      if (id === 13)
        assert.match(
          await turn.innerText(),
          /97.19%[\s\S]*99.08%[\s\S]*100.00%/,
        );
      if (id === "video")
        assert.match(await turn.innerText(), /影音處理[\s\S]*20\.04/);
      if (id === "scope") assert.match(await turn.innerText(), /橋梁/);
      if (id === "proposal") assert.match(await turn.innerText(), /遙測/);
      if (i < order.indexOf("proposal"))
        assert.doesNotMatch(await page.innerText("#feed"), /Telemetry/);
      if (["text", 4, 10].includes(id)) {
        await click("#round" + i + " .file");
        const data = await page.innerText("#source");
        if (id === 10) assert.match(data, /94.49%/);
        else {
          assert(
            data.includes(
              (phone ? "LinkOut" : "Telemetry") + ".begin(Serial, BINARY_MODE)",
            ),
          );
          assert(data.includes("-0.05"));
          if (id === "text") draft = data;
          else
            assert.equal(data, draft.replace("BINARY_MODE 0", "BINARY_MODE 1"));
        }
        await click("#closeFile");
      }
    }
    assert.equal(await page.locator(".comparison").count(), 15);
    assert(await page.isVisible("#finish"));
    await click("#undo");
    await click("#alt");
    await accept();
    await send();
    await click("#skip");
    await click("#review");
    await page.fill("#notes", "還要再量電流");
    await page.reload();
    assert.equal(await page.inputValue("#notes"), "還要再量電流");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      click("#export"),
    ]);
    const md = fs.readFileSync(await download.path(), "utf8");
    assert(
      md.includes("還要再量電流") &&
        md.includes("FB FF") &&
        md.includes("71.37%") &&
        md.includes("−3.86 個百分點"),
    );
    if (phone) await click("#menu");
    await click("#activity button:last-child");
    await page.waitForSelector("#latest");
    await click("#latest");
    if (phone) await click("#menu");
    page.once("dialog", (d) => d.accept());
    await click("#reset");
    assert(await page.isVisible("#empty"));
    assert.deepEqual(errors, []);
    console.log("Offline workspace OK", width);
    await page.close();
  }
} finally {
  await browser.close();
}
