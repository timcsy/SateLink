"use strict";
const $ = (id) => document.getElementById(id);
const all = (selector) => [...document.querySelectorAll(selector)];
const captions = {
  connect: "從 Arduino 接到地面站",
  usb: "第一筆資料如何抵達電腦",
  binary: "溫度和位元組的雙向轉換",
  batch: "組批、等待與差分還原",
};
const narration = {
  usb: "現在還沒接溫度計。溫度是 26.31 度。我們先給這筆數據一個編號，再寫上溫度的代號。最後填入溫度，換到下一行，電腦就能收到這筆數據。請看右邊的畫面，每收到一筆，編號就會加一。",
  binary:
    "先把 26.31 乘以 100，就可以保留兩位小數。一個格子只能放 0 到 255，放不下這麼大的數字。所以我們把它除以 256，得到 10，還剩 71。先把 71 寫在第一個格子，換個寫法就是 47。再把 10 放到第二個格子，畫面上就會顯示 0A。電腦把 10 乘以 256，加回 71，再除以 100。",
  connect:
    "先把程式傳到板子上，然後關掉剛才看溫度的視窗。打開地面站，目前畫面上的曲線來自內建的範例。選溫度文字，下面的小方框先留著。按下連接，選自己的板子。看到筆數增加，就代表收到資料了。先停止接收，保存原始檔案，這樣才能把連接交還給編輯器。把畫面上這個零改成一，再把程式傳到板子上。回到地面站，切換到另一個選項，再連一次。如果收到的筆數一直增加，溫度也跟剛才一樣，就成功了。",
  batch:
    "假設每秒測量一次，每次都得重複傳送相同的說明。現在我們等五筆一起傳，第一筆要等四秒鐘。第一個數保持原樣，後面只記跟前一個數相差多少。最後把這些差值依次加回去，就能還原全部的數字。",
};
for (const el of all("[data-film]")) {
  const id = el.dataset.film,
    src = "media/" + id;
  el.innerHTML =
    '<div class="player"><video playsinline preload="metadata" aria-label="' +
    captions[id] +
    '" poster="' +
    src +
    '.png" src="' +
    src +
    '.mp4"></video><button class="play" aria-label="播放中文配音動畫">▶　播放動畫</button></div><div class="caption"><span>動畫　/　中文旁白與字幕 · ' +
    ({ binary: 30, connect: 40 }[id] || 20) +
    ' 秒</span><a download href="' +
    src +
    '.mp4">下載影片 ↓</a></div>';
  el.insertAdjacentHTML(
    "beforeend",
    "<details><summary>旁白文字稿</summary><p>" +
      narration[id] +
      "</p></details>",
  );
  const video = el.querySelector("video"),
    play = el.querySelector(".play");
  play.onclick = async () => {
    video.controls = true;
    play.hidden = true;
    try {
      await video.play();
    } catch {
      play.hidden = false;
    }
  };
  video.onended = () => {
    video.controls = false;
    play.hidden = false;
    play.textContent = "↻　再看一次";
  };
  video.onplay = () => {
    play.hidden = true;
    video.controls = true;
    all("video").forEach((v) => {
      if (v !== video) v.pause();
    });
  };
}
const fields = [
  [0, 1, "起始碼", "53 4C，即 ASCII 的 S 和 L"],
  [2, 2, "版本", "01，SL v1"],
  [3, 3, "類型", "23（十六進位），單筆溫度"],
  [4, 4, "品質旗標", "01 有效，04 讀取失敗"],
  [5, 8, "工作階段", "32 位元無號整數，區分不同次紀錄"],
  [9, 12, "序號", "32 位元無號整數"],
  [13, 16, "採樣時間", "32 位元無號整數，毫秒，非日曆時間"],
  [17, 18, "內容長度", "03 00，共 3 B，不含檢查碼"],
  [19, 19, "感測器 ID", "18–20（十進位），預設 18 即 0x12"],
  [20, 21, "溫度", "有號 16 位元，單位 0.01 °C。失敗時填零，讀取前先看旗標"],
  [
    22,
    23,
    "CRC 檢查碼",
    "檢查位移 2–21。CRC-16，初值 0xFFFF，多項式 0x1021，不反射，輸出不再互斥或",
  ],
];
$("fields").innerHTML = fields
  .map(
    ([a, b, name, desc]) =>
      "<tr><td>" +
      (a === b ? a : a + "–" + b) +
      "</td><td>" +
      name +
      "</td><td>" +
      desc +
      "</td></tr>",
  )
  .join("");
const purpose = {
  AutoMessage: "自訂 $Science 訊息，自動傳送欄位格式並在地面站還原。",
  TelemetryBasic: "從文字切換到單筆二進位，USB 模擬溫度。",
  TelemetryBatch: "分開設定讀取頻率、輸出頻率和組批上限。",
  AdaptiveTemperature: "比較不同差分與自動壓縮策略。",
  Direct: "直接使用百分之一度整數，略過浮點文字轉換。",
  OneFlag: "用 FastPrint 保留 print 寫法，編譯時切換模式。",
  MultiRate: "兩路溫度各有自己的送出頻率。自訂的文字標籤需另寫接收規則。",
  MultiSensor: "GPS、高度、氣壓、加速度與陀螺儀共用序號，分路排程。",
  Signal: "以二進位傳送 A0 原始讀值。",
  StudentPolicy: "自行定義選樣、關鍵影格與差分規則。",
  Temperature: "先組文字再看封包的十六進位表示。這份輸出是文字預覽。",
  AdaptiveRadio:
    "進階模擬。Mega 2560、SD 函式庫與記憶卡（CS 10）、Serial1 電台。",
  EventRecovery:
    "進階事件修復。Mega 2560、SD 函式庫與記憶卡（CS 10）、Serial1 電台。雙向回報需兩端配合。",
};
function save(name, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([data], { type: "application/octet-stream" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function sketch(el, name) {
  const original = examples[name];
  const toggle = original.includes("#define BINARY_MODE 0");
  el.innerHTML =
    '<div class="bar"><span>' +
    name +
    ".ino</span>" +
    (toggle
      ? '<select aria-label="程式輸出模式"><option value="0">0 · 文字</option><option value="1">1 · 二進位</option></select>'
      : "") +
    '<button>複製</button><button>下載 .ino</button></div><pre tabindex="0"></pre>';
  const pre = el.querySelector("pre"),
    mode = el.querySelector("select"),
    [copy, download] = el.querySelectorAll("button");
  paintArduino(pre, original);
  if (mode)
    mode.onchange = () => {
      paintArduino(
        pre,
        original.replace(
          "#define BINARY_MODE 0",
          "#define BINARY_MODE " + mode.value,
        ),
      );
    };
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(pre.textContent);
      copy.textContent = "已複製";
    } catch {
      const r = document.createRange();
      r.selectNodeContents(pre);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      copy.textContent = "請手動複製";
    }
    setTimeout(() => (copy.textContent = "複製"), 2200);
  };
  download.onclick = () => save(name + ".ino", pre.textContent);
}
for (const el of all("[data-code]")) sketch(el, el.dataset.code);
for (const name of Object.keys(purpose))
  $("example").add(new Option(name, name));
$("example").onchange = () => {
  const name = $("example").value;
  $("purpose").textContent = purpose[name];
  sketch($("library"), name);
};
$("example").onchange();
function encode(raw, ok) {
  const b = new Uint8Array(24),
    v = new DataView(b.buffer);
  b.set([83, 76, 1, 35, ok ? 1 : 4]);
  v.setUint32(5, 1, true);
  v.setUint32(9, 42, true);
  v.setUint32(13, 1000, true);
  v.setUint16(17, 3, true);
  b[19] = 18;
  v.setInt16(20, raw, true);
  let crc = 65535;
  for (const n of b.slice(2, 22)) {
    crc ^= n << 8;
    for (let bit = 0; bit < 8; bit++)
      crc = ((crc << 1) ^ (crc & 32768 ? 4129 : 0)) & 65535;
  }
  v.setUint16(22, crc, true);
  return b;
}
let selected = 20;
function render() {
  const t = $("temp").value.trim().replace("−", "-").toUpperCase(),
    ok = t !== "NA",
    raw = ok ? Math.round(Number(t) * 100) : 0;
  const invalid =
    ok && (!/^-?\d{1,3}(\.\d{1,2})?$/.test(t) || raw < -32768 || raw > 32767);
  $("bin").disabled = $("txt").disabled = invalid;
  $("message").textContent = invalid
    ? "請輸入 −327.68 至 327.67，最多兩位小數，或 NA。"
    : "文字輸出　／　下一行以換行結束";
  for (const id of ["ascii", "bytes", "field", "math"]) $(id).textContent = "";
  if (invalid) return;
  const bytes = encode(raw, ok),
    hex = (n) => n.toString(16).padStart(2, "0").toUpperCase(),
    text = "SENSOR,42,TEMP," + (ok ? (raw / 100).toFixed(2) : "NA");
  $("ascii").textContent = text;
  function inspect(i) {
    selected = i;
    const [a, b, name, desc] = fields.find(([a, b]) => a <= i && i <= b);
    $("field").textContent =
      name +
      "　·　" +
      Array.from(bytes.slice(a, b + 1), hex).join(" ") +
      "　／　" +
      desc;
    Array.from($("bytes").children).forEach((btn, j) => {
      btn.classList.toggle("selected", j >= a && j <= b);
      btn.setAttribute("aria-pressed", j >= a && j <= b);
    });
  }
  bytes.forEach((n, i) => {
    const btn = document.createElement("button");
    btn.className = "byte" + (i === 20 || i === 21 ? " value" : "");
    btn.innerHTML = "<small>" + i + "</small>" + hex(n);
    btn.onclick = () => inspect(i);
    $("bytes").append(btn);
  });
  inspect(selected);
  $("math").textContent = ok
    ? "低位 " +
      bytes[20] +
      " ＋ 高位 " +
      bytes[21] +
      " × 256 = " +
      (raw & 65535) +
      (raw < 0 ? "。最高位是 1，減去 65536 得到 " + raw : "") +
      "。除以 100 還原為 " +
      (raw / 100).toFixed(2) +
      " °C。"
    : "旗標 04 代表無效。即使溫度欄是 00 00，也不能把它解讀成零度。";
  $("bin").onclick = () => save("temperature.bin", bytes);
  $("txt").onclick = () => save("temperature.txt", text + "\r\n");
}
$("temp").oninput = render;
for (const el of all("[data-temp]"))
  el.onclick = () => {
    $("temp").value = el.dataset.temp;
    selected = el.dataset.temp === "NA" ? 4 : 20;
    render();
  };
render();
function duration() {
  const hz = +$("hz").value,
    n = +$("n").value,
    ms = ((n - 1) * 1000) / hz;
  $("hzVal").textContent = hz + " Hz";
  $("nVal").textContent = n + " 筆";
  $("wait").textContent =
    "等滿一批需 (" +
    n +
    " − 1) ÷ " +
    hz +
    " ≈ " +
    (ms / 1000).toFixed(3) +
    " 秒。" +
    (ms > 500
      ? "若設 500 ms 上限並持續 poll，約半秒就會先送出，通常裝不滿。"
      : "在 500 ms 內可以等滿，實際時間仍受主迴圈影響。");
}
$("hz").oninput = $("n").oninput = duration;
duration();
function route() {
  const [key, anchor] = location.hash.slice(1).split("/");
  const current = all("main>section").find((s) => s.id === key) || $("guide");
  all("video").forEach((v) => v.pause());
  for (const s of all("main>section")) s.hidden = s !== current;
  for (const link of all("nav a")) {
    const active = link.hash === "#" + current.id;
    link.classList.toggle("active", active);
    if (active) {
      link.setAttribute("aria-current", "page");
      document.title = "SateLink · " + link.textContent;
    } else link.removeAttribute("aria-current");
  }
  const frame = current.querySelector("iframe");
  if (frame && !frame.src) frame.src = frame.dataset.src;
  const target = anchor && $(anchor);
  if (target && current.contains(target)) target.scrollIntoView();
  else window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);
route();

for (const pre of all("article>pre"))
  if (/Telemetry|#include/.test(pre.textContent)) paintArduino(pre);
