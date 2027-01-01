// Regenerate the three silent, captioned lessons with Chromium and ffmpeg.
import { spawn } from "node:child_process";
import fs from "node:fs";
import { once } from "node:events";
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright");
const browser = await chromium.launch(
  process.env.CHROME ? { channel: "chrome" } : {},
);
const page = await browser.newPage();
await page.setContent('<canvas width="1280" height="720"></canvas>');
await page.evaluate(() => {
  const c = document.querySelector("canvas"),
    g = c.getContext("2d");
  const mint = "#78f2ce",
    gold = "#ffcb78",
    white = "#f4faf9",
    dim = "#a7c6ca",
    ink = "#0b2832";
  function box(x, y, w, h, r, color) {
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  }
  function line(x, y, X, Y, color, w = 3) {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(X, Y);
    g.stroke();
  }
  function dot(x, y, r, col) {
    g.fillStyle = col;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  function txt(t, x, y, s, col = white, align = "center", mono = false) {
    g.fillStyle = col;
    g.font =
      "600 " +
      s +
      "px " +
      (mono
        ? "Menlo,monospace"
        : '"PingFang TC","Noto Sans CJK TC",sans-serif');
    g.textAlign = align;
    g.fillText(t, x, y);
  }
  function pcb(t) {
    box(110, 219, 320, 211, 20, "#0c6062");
    box(110, 210, 320, 211, 20, "#138889");
    for (let x = 145; x <= 400; x += 18)
      for (const y of [228, 402]) {
        box(x - 8, y - 8, 17, 17, 2, ink);
        dot(x, y, 4, gold);
      }
    for (let i = 0; i < 5; i++) {
      line(174, 268 + i * 10, 240, 268 + i * 10, "#47b2ae");
      line(240, 268 + i * 10, 284, 312 + i * 10, "#47b2ae");
    }
    for (let x = 240; x < 390; x += 12) box(x, 312, 6, 69, 2, "#c0dddd");
    box(229, 321, 170, 51, 5, ink);
    txt("328P", 314, 355, 24, dim, "center", true);
    box(82, 251, 94, 61, 6, "#cedcdd");
    box(78, 259, 12, 45, 2, "#759298");
    box(98, 355, 66, 33, 5, ink);
    txt("UNO", 284, 285, 38);
    txt("TX", 371, 270, 18);
    dot(371, 288, 9, t % 1 < 0.38 ? gold : "#406867");
  }
  const scripts = [
    [
      "Arduino 如何送出一筆溫度？",
      "每秒執行一次 loop，先用 26.31 °C 當測試值。",
      "print 依序放入標頭、序號和欄位名稱。",
      "println 寫入溫度並結束這一行，經由 USB 送出。",
      "接收端讀完一行，下一筆的序號加一。",
    ],
    [
      "兩個位元組，怎麼還原溫度？",
      "先約定精度為 0.01 °C，把 26.31 乘以 100。",
      "2631 等於 10 × 256 加 71，剛好拆成兩份。",
      "用十六進位表示，先送低位 47，再送高位 0A。",
      "接收端反向計算，再除以 100，就回到 26.31 °C。",
    ],
    [
      "省下頻寬，為什麼畫面反而慢了？",
      "每秒量一筆，分開送就要重複寫五次封包資訊。",
      "改成每五筆送一包，第一筆要等到第 4 秒。",
      "把第一筆完整留下，後面改記和前一筆的差。",
      "從第一筆開始逐次加回差值，就能還原整批。",
    ],
  ];
  window.frame = (film, t) => {
    const k = Math.floor(t / 5),
      u = (t % 5) / 5,
      s = scripts[film];
    box(0, 0, 1280, 720, 0, ink);
    for (let x = 0; x < 1280; x += 32)
      for (let y = 0; y < 720; y += 32) dot(x, y, 1.4, "#20434b");
    txt("SateLink    /    0" + (film + 1), 66, 72, 26, mint, "left", true);
    txt(s[0], 65, 138, 43, white, "left");
    for (let i = 0; i < 4; i++)
      box(970 + i * 60, 62, 49, 6, 3, i <= k ? mint : "#34565b");
    if (!film) {
      pcb(t);
      line(430, 310, 725, 310, "#527f84", 7);
      for (let i = 0; i < 3; i++) {
        let x = 430 + ((t * 0.55 + i * 0.15) % 1) * 300;
        box(x, 302, 25, 16, 6, mint);
      }
      box(719, 202, 490, 248, 16, "#315462");
      box(731, 214, 466, 224, 10, "#061e27");
      for (let i = 0; i < 3; i++)
        dot(759 + i * 22, 241, 5, [gold, mint, dim][i]);
      txt("115200", 1169, 250, 20, dim, "right", true);
      let str = "SENSOR,1,TEMP,26.31";
      txt(
        k === 0
          ? "等待第一筆資料…"
          : k === 1
            ? str.slice(0, Math.floor(15 * u))
            : str,
        753,
        323,
        28,
        mint,
        "left",
        k !== 0,
      );
      if (k === 3)
        for (let i = 1; i <= Math.min(2, Math.floor(u * 4)); i++)
          txt(
            str.replace("1,", i + 1 + ","),
            753,
            323 + i * 41,
            28,
            white,
            "left",
            true,
          );
      txt("26.31 °C", 265, 502, 35, gold);
      txt("USB", 575, 284, 23, dim);
      txt("序列監控視窗", 961, 502, 30, dim);
    } else if (film === 1) {
      const vals = [
        ["26.31", "× 100", "2631"],
        ["2631", "=", "10 × 256 + 71"],
        ["47", "→", "0A"],
        ["(71 + 256 × 10)", "÷ 100 =", "26.31 °C"],
      ][k];
      for (let i = 0; i < 3; i++) {
        const x = [300, 640, 980][i];
        g.globalAlpha = Math.max(0.15, Math.min(1, u * 6 - i * 1.5 + 0.2));
        if (i !== 1) box(x - 210, 253, 420, 142, 22, "#193f49");
        txt(
          vals[i],
          x,
          345,
          vals[i].length > 9 ? 39 : i === 1 ? 44 : 57,
          i === 0 ? mint : i === 2 ? gold : white,
        );
        g.globalAlpha = 1;
      }
      txt(
        [
          "攝氏度 → 百分之一度",
          "高位 10　│　低位 71",
          "低位 71　│　高位 10",
          "先合併兩個位元組，再換回攝氏度",
        ][k],
        640,
        488,
        32,
        dim,
      );
    } else {
      const values = [2000, 2001, 2005, 2003, 2006],
        diff = [2000, "+1", "+4", "−2", "+3"];
      for (let i = 0; i < 5; i++) {
        let x = 113 + i * 217;
        txt(i + " 秒", x + 91, 240, 26, dim);
        if (i > u * 6 && k !== 2) continue;
        box(x, 267, 185, 92, 12, "#1c4550");
        txt(
          k === 2 ? diff[i] : values[i],
          x + 92,
          327,
          39,
          mint,
          "center",
          true,
        );
        if (k === 0) box(x, 379, 185, 19, 5, gold);
        if (k === 1) box(x, 379, 217, 19, 0, i === 0 ? gold : mint);
        if (k === 3) txt(diff[i], x + 92, 414, 31, gold);
      }
      txt(
        k === 3 && u < 0.67
          ? "從第一筆依序加回差值"
          : [
              "逐筆傳送　120 B",
              "合成一批　42 B",
              "批內差分　38 B",
              "還原結果　5 筆一致",
            ][k],
        640,
        508,
        37,
        white,
      );
    }
    box(0, 566, 1280, 154, 0, "#071e27");
    txt(s[k + 1], 640, 644, 36, white);
    box(0, 712, (1280 * t) / 20, 8, 0, mint);
    return c.toDataURL().split(",")[1];
  };
});
for (let i = 0; i < 3; i++) {
  fs.mkdirSync("dist/visuals", { recursive: true });
  const base = "dist/visuals/" + ["usb", "binary", "batch"][i];
  const ff = spawn(
    "ffmpeg",
    [
      "-v",
      "error",
      "-y",
      "-f",
      "image2pipe",
      "-framerate",
      "15",
      "-i",
      "-",
      "-c:v",
      "libx264",
      "-crf",
      "19",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      base + ".mp4",
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  for (let f = 0; f < 300; f++) {
    const buf = Buffer.from(
      await page.evaluate(([i, t]) => window.frame(i, t), [i, f / 15]),
      "base64",
    );
    if (f === [195, 222, 222][i]) fs.writeFileSync(base + ".png", buf);
    if (!ff.stdin.write(buf)) await once(ff.stdin, "drain");
  }
  ff.stdin.end();
  if ((await once(ff, "exit"))[0]) throw Error(base);
}
await browser.close();
