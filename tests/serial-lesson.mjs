// Replay actual Uno UART captures through a simulated Web Serial port.
import assert from "node:assert/strict";
import fs from "node:fs";
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const browser = await chromium.launch(
  process.env.CHROME ? { channel: "chrome" } : {},
);
const base = process.env.SITE_URL || "http://127.0.0.1:8613/";
try {
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  p.setDefaultTimeout(6000);
  await p.addInitScript(() => {
    Object.defineProperty(navigator, "serial", {
      value: {
        requestPort: async () => {
          if (window.cancelRequest)
            throw new DOMException("Cancelled", "NotFoundError");
          return {
            writable: window.rejectWrite
              ? {
                  getWriter: () => ({
                    write: async (data) => {
                      if (window.allowAck) {
                        window.ack = [...data];
                        return;
                      }
                      throw Error("offline");
                    },
                    releaseLock: () => {},
                  }),
                }
              : null,
            open: async function (options) {
              if (window.opened) throw Error("Already open");
              window.opened = options.baudRate;
              this.readable = new ReadableStream({
                start(controller) {
                  window.uart = controller;
                },
              });
            },
            close: async () => {
              window.opened = 0;
            },
          };
        },
      },
    });
  });
  await p.goto(base);
  const [zip] = await Promise.all([
    p.waitForEvent("download"),
    p.locator("#guide a[download]").first().click(),
  ]);
  assert.equal(zip.suggestedFilename(), "SateLink.zip");
  const downloads = [];
  for (const name of ["temperature.txt", "temperature.bin"]) {
    const [f] = await Promise.all([
      p.waitForEvent("download"),
      p.locator('a[href="' + name + '"]').click(),
    ]);
    const data = fs.readFileSync(await f.path());
    assert.deepEqual(data, fs.readFileSync("site/" + name));
    downloads.push({
      name,
      mimeType: "application/octet-stream",
      buffer: data,
    });
  }
  await p.click('nav a[href="#station"]');
  await p.frameLocator("#station iframe").locator("#serial").waitFor();
  const s = p.frames().find((f) => f.url().includes("station.html"));
  assert.match(await s.innerText("#sourceState"), /尚未連接/);
  await s.evaluate(() => (window.cancelRequest = true));
  await s.click("#serial");
  await s.waitForFunction(() =>
    document.getElementById("status").textContent.includes("尚未選擇"),
  );
  await s.evaluate(() => (window.cancelRequest = false));
  for (const mode of [0, 1]) {
    const bytes = fs.readFileSync(
      process.env.UNO_DIR
        ? process.env.UNO_DIR + "/" + mode + ".bin"
        : mode
          ? "site/temperature.bin"
          : "site/temperature.txt",
    );
    assert.equal(bytes.length, mode ? 96 : 84);
    await s.selectOption("#format", { index: mode ? 0 : 1 });
    if (!mode) assert.match(await s.innerText("#status"), /異常 0/);
    await s.click("#serial");
    await s.waitForFunction(() => window.opened === 115200);
    await s.evaluate(
      (arr) => {
        const bytes = Uint8Array.from(arr);
        for (let i = 0; i < bytes.length; i += 7)
          uart.enqueue(bytes.slice(i, i + 7));
      },
      [...bytes],
    );
    await s.waitForFunction(
      () => document.querySelector("#stats b").textContent === "4",
    );
    assert.match(await s.innerText("#latest"), /26.31 °C/);
    assert.match(await s.innerText("#sourceState"), /正在接收/);
    console.log("While receiving:", await s.innerText("#stats"));
    await s.click("#serial");
    await s.waitForFunction(() => window.opened === 0);
    assert.equal(await s.textContent("#stats b"), "4");
    console.log("Stopped:", await s.innerText("#note"));
    const [file] = await Promise.all([
      p.waitForEvent("download"),
      s.click("#raw"),
    ]);
    assert.deepEqual(fs.readFileSync(await file.path()), bytes);
    const [csv] = await Promise.all([
      p.waitForEvent("download"),
      s.click("#save"),
    ]);
    const rows = fs
      .readFileSync(await csv.path(), "utf8")
      .trim()
      .split("\n");
    assert.equal(rows.length, 5);
    assert(rows.slice(1).every((row) => row.includes("2631")));
    console.log(rows.slice(0, 2));
  }
  await s.selectOption("#format", { index: 1 });
  await s.selectOption("#baud", "9600");
  await s.click("#serial");
  await s.waitForFunction(() => window.opened === 9600);
  assert(await s.isDisabled("#baud"));
  await s.evaluate(() =>
    uart.enqueue(new TextEncoder().encode("SECEP,42,TEMP,26.")),
  );
  await s.waitForFunction(
    () =>
      document.querySelector("#stats article:last-child b").textContent !== "0",
  );
  assert.equal(await s.textContent("#stats b"), "0");
  await s.evaluate(() =>
    uart.enqueue(
      new TextEncoder().encode("31\r\n$Temp,26.31\r\nSENSOR,43,TEMP,NA\r\n"),
    ),
  );
  await s.waitForFunction(
    () => document.querySelector("#stats b").textContent === "3",
  );
  assert.match(await s.innerText("#latest"), /NA/);
  await s.click("#serial");
  await s.waitForFunction(() => window.opened === 0);
  for (const [mode, file] of downloads.entries()) {
    await s.selectOption("#format", { index: mode ? 0 : 1 });
    await s.locator("#file").setInputFiles(file);
    await s.waitForFunction(
      (name) => document.getElementById("name").textContent === name,
      file.name,
    );
    assert.equal(await s.textContent("#stats b"), "4");
    assert.match(await s.innerText("#latest"), /26.31 °C/);
  }
  // Join one packet late. Feed a partial format frame across two refreshes.
  const bin = fs.readFileSync("dist/custom.bin");
  const size = 21 + bin.readUInt16LE(17);
  let end = size;
  while (bin[end + 3] !== 240) end += 21 + bin.readUInt16LE(end + 17);
  await s.click("#formatTools summary");
  for (const reject of [false, true]) {
    await s.click("#clearFormats");
    await s.evaluate((v) => (window.rejectWrite = v), reject);
    await s.check("#reportLink");
    await s.click("#serial");
    await s.waitForFunction(() => window.opened === 9600);
    const send = (b) =>
      s.evaluate((a) => uart.enqueue(new Uint8Array(a)), [...b]);
    await send(bin.subarray(size, end + 5));
    await s.waitForFunction(() =>
      document.querySelector("#msgCount").textContent.includes("等待格式 16"),
    );
    await s.waitForFunction(() =>
      document.querySelector("#linkState").textContent.includes("單向接收"),
    );
    await send(bin.subarray(end + 5, end + size));
    await s.waitForFunction(() =>
      document.querySelector("#msgCount").textContent.includes("自訂 16"),
    );
    assert.match(
      await s.innerText("#messagePreview"),
      /Science,26.31,1013.2,65.42/,
    );
    await s.click("#serial");
    await s.waitForFunction(() => window.opened === 0);
  }
  const sync = fs.readFileSync("dist/sync.bin");
  await s.evaluate(() => {
    window.allowAck = true;
    window.rejectWrite = true;
  });
  await s.check("#reportLink");
  await s.click("#serial");
  await s.waitForFunction(() => window.opened === 9600);
  const sendSync = (b) =>
    s.evaluate((a) => uart.enqueue(new Uint8Array(a)), [...b]);
  const n = 21 + sync.readUInt16LE(17);
  await sendSync(sync.subarray(0, 8));
  await sendSync(sync.subarray(8, n));
  await s.waitForFunction(() => window.ack?.[3] === 245);
  const ack = await s.evaluate(() => window.ack);
  assert.equal(ack[19], sync[19]);
  await sendSync(sync.subarray(n));
  await s.waitForFunction(() =>
    document.querySelector("#msgCount").textContent.includes("自訂 160"),
  );
  assert.match(await s.innerText("#msgIds"), /Drift.*Message ID/);
  await s.click("#serial");
  await s.waitForFunction(() => window.opened === 0);
  // Reconnect without a map in this tab. No traffic is needed for a known ID.
  const stable = fs.readFileSync("dist/stable.bin");
  const head = 21 + stable.readUInt16LE(17);
  const onlyData = stable.subarray(
    head,
    head + 21 + stable.readUInt16LE(head + 17),
  );
  assert.equal(onlyData[3], 247);
  await s.evaluate(() => {
    window.ack = null;
  });
  await s.click("#serial");
  await s.waitForFunction(() => window.opened === 9600);
  await sendSync(onlyData);
  await s.waitForFunction(() =>
    document.querySelector("#msgCount").textContent.includes("自訂 1"),
  );
  assert.equal(await s.evaluate(() => window.ack), null);
  await s.click("#serial");
  await s.waitForFunction(() => window.opened === 0);
  // Erasing cached formats mimics a receiver which has never heard this sender.
  await s.click("#clearFormats");
  await s.click("#serial");
  await s.waitForFunction(() => window.opened === 9600);
  await sendSync(onlyData);
  await s.waitForFunction(() => window.ack?.[3] === 249);
  await s.waitForFunction(() =>
    document.querySelector("#msgCount").textContent.includes("等待格式 1"),
  );
  await sendSync(stable.subarray(0, head));
  await s.waitForFunction(() => window.ack?.[3] === 245);
  await s.waitForFunction(() =>
    document.querySelector("#msgCount").textContent.includes("自訂 1"),
  );
  await s.click("#serial");
  await s.waitForFunction(() => window.opened === 0);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
