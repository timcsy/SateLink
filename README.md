# SateLink 0.18

[中文入門指南](https://timcsy.github.io/SateLink/) · [實作教學](https://timcsy.github.io/SateLink/#tutorial) · [規格參考](https://timcsy.github.io/SateLink/#reference) · [地面站](https://timcsy.github.io/SateLink/#station) · [開發體驗](https://timcsy.github.io/SateLink/#development) · [離線版](knowledge/lab.html) 可下載後直接用瀏覽器開啟。按 Tab 採納提問，按 Enter 送出。
[版本與提交對照](knowledge/revisions.md)

獨立的 SL v1 遙測工具。Arduino 負責編碼，Rust 解碼器可編譯成命令列或 WebAssembly。應用程式自行管理任務設定、教材、底圖、資料集與整合測試。核心不讀取其他儲存庫。

## 建置與驗證

準備 Rust、C++11、Node.js 22 以上與 zip。在本目錄執行

~~~sh
rustup target add wasm32-unknown-unknown
tools/build.sh
dist/satelink dist/full.bin > samples.csv
printf 'SENSOR,1,TEMP,-0.05\n' | dist/satelink --text -
# 另外安裝 Playwright 和 Chromium
node tests/browser.mjs
# 另外安裝 Arduino CLI 和 arduino:avr
arduino-cli lib install SD@1.3.0
tools/boards.sh
~~~

直接開啟 dist/SateLink.html，比較同一段振動以 1 Hz 與 10 Hz 取樣時的有效筆數。兩種資料由 C++ 編碼器現場產生。原始二進位可匯出並重新解碼。Web Serial 需要支援的瀏覽器和使用者授權。

## 從外部使用

- Arduino IDE 安裝 dist/SateLink.zip。參見 [Arduino 介面](arduino/SateLink/README.md)。
- Rust 將 [station](station/Cargo.toml) 加入應用的 Cargo dependencies，呼叫 satelink::decode。
- 網頁可載入 dist/satelink.wasm 與 [client.mjs](station/client.mjs)，持久化由 [store.mjs](station/store.mjs) 提供。事件代碼、感測器來源與校正值由應用解釋。

[開發知識庫](knowledge/README.md) · [版本年表](knowledge/project-log.md) · [工程決策與反例](knowledge/decisions.md) · [驗證指南](knowledge/verification.md)

## 重跑歷代實驗

執行 `tools/research.sh` 重建通用資料、測試 Rust / WASM 與 Arduino 模擬。執行 `node tests/research/compare.mjs` 逐欄比對封存基準。兩行都加 `--host` 即可略過 AVR。[操作說明](knowledge/replay/method.md) · [本次結果與歷史差異](knowledge/replay/README.md)


## 中文教學網站

執行 `tools/site.sh` 建置 `dist/web`。函式庫、12 份草稿、WASM 地面站與開發回放都取自同一份原始碼。動畫影片是預先製作的靜態檔案，建置不需要語音服務。用 HTTP 伺服器提供這個目錄後，設定 `SITE_URL` 為網址，執行 `node tests/site.mjs`。瀏覽器序列埠需要安全來源與使用者授權。
