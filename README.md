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

## 二進位轉 Message

[自訂 $Science 與自動格式廣播](knowledge/auto-schema.md) · Arduino 範例 AutoMessage。先寫文字，再只改 BINARY_MODE 切換二進位。

[Schema 輪播比較](knowledge/carousel.md) · [穩定飛行與按需同步](knowledge/stable-flight.md)

收到 ACK 後，所有格式共用每 60 秒 29 B 的輪播預算。回程中斷後，新站可被動拼回格式並回填收到的量測。預設為獨立 XOR 輪播，保留既有量測封包。若飛行端與地面站都已更新，可在引入 SateLink 前加上 `#define SATELINK_CAROUSEL 3` 加快換站。設為 0 可使用前版版本公告。

[啟動同步、Message ID、ACK 與單向降級](knowledge/schema-sync.md) · [前版批次與差分](knowledge/schema-batches.md)

地面站預設只接收。需要 ACK 時，連線前勾選格式確認。第一筆會暫存，等待確認或完成三次公告。低頻或暫停時請持續呼叫 Telemetry.poll()，結束時呼叫 Telemetry.flush()。新版地面站可讀舊資料。舊批次接收器在引入 SateLink 前設定 `#define SATELINK_SCHEMA_SYNC 0`，僅支援單筆時設定 `#define SATELINK_SCHEMA_BATCH 0`。

開啟[訊息範例](https://timcsy.github.io/SateLink/station.html#messages)或離線地面站，在 SL 二進位模式匯入檔案。
選擇逐封包或時間窗，下載 SerialPortRx.log。命令列與瀏覽器使用同一份 Rust 格式化程式。
[格式與驗證](knowledge/messages.md)

~~~sh
dist/satelink --messages site/temperature.bin > SerialPortRx.log
dist/satelink --messages --temp 18 --interval 5 flight.bin > window.log
~~~

## 從外部使用

- Arduino IDE 安裝 dist/SateLink.zip。參見 [Arduino 介面](arduino/SateLink/README.md)。
- Rust 將 [station](station/Cargo.toml) 加入應用的 Cargo dependencies，呼叫 satelink::decode。
- 網頁可載入 dist/satelink.wasm 與 [client.mjs](station/client.mjs)，持久化由 [store.mjs](station/store.mjs) 提供。事件代碼、感測器來源與校正值由應用解釋。

[開發知識庫](knowledge/README.md) · [版本年表](knowledge/project-log.md) · [工程決策與反例](knowledge/decisions.md) · [驗證指南](knowledge/verification.md)

## 重跑歷代實驗

執行 `tools/research.sh` 重建通用資料、測試 Rust / WASM 與 Arduino 模擬。執行 `node tests/research/compare.mjs` 逐欄比對封存基準。兩行都加 `--host` 即可略過 AVR。[操作說明](knowledge/replay/method.md) · [本次結果與歷史差異](knowledge/replay/README.md)


## 中文教學網站

執行 `tools/site.sh` 建置 `dist/web`。函式庫、12 份草稿、WASM 地面站與開發回放都取自同一份原始碼。動畫影片是預先製作的靜態檔案，建置不需要語音服務。用 HTTP 伺服器提供這個目錄後，設定 `SITE_URL` 為網址，執行 `node tests/site.mjs`。瀏覽器序列埠需要安全來源與使用者授權。

### 從學生下載的 ZIP 驗證序列輸出

先建置網站。安裝 simavr、libelf、pkg-config、Arduino CLI 與 arduino:avr 後執行 `tools/capture-uno.sh`，也可將剛下載的 ZIP 路徑作為第一個參數。腳本分兩種模式編譯 TelemetryBasic，在 16 MHz 的模擬 Uno 跑 3.5 秒並擷取 UART0。將 `SITE_URL` 指向網站後執行 `UNO_DIR=dist/uart node tests/serial-lesson.mjs`。測試把每批 7 B 交給模擬的 Web Serial，核對即時筆數、溫度、停止接收、下載、重新連線及半行文字。省略 UNO_DIR 則使用網站提供的兩份固定樣本。這不涵蓋實體 USB 驅動、線材與裝置權限對話框。

### Teensy 4.1

參見[從 USB 到無線](https://timcsy.github.io/SateLink/#guide/radio)。建置網站後，執行以下指令編譯下載包與教學頁另附的 RadioTemperature。模式可切換的程式會編譯兩次。驗證環境為 Teensy 4.1、USB Serial、Teensy 1.62.0（含 OneWire）及 DallasTemperature 4.1.0。

```sh
export ARDUINO_BOARD_MANAGER_ADDITIONAL_URLS=https://www.pjrc.com/teensy/package_teensy_index.json
arduino-cli core update-index
arduino-cli core install teensy:avr@1.62.0
arduino-cli lib install DallasTemperature@4.1.0
tools/teensy.sh
```

上面的 Uno UART 測試僅供通訊格式回歸。Mega 範例的 SD 與 Serial1 配置不能直接套用到課堂電台。
