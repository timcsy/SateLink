# 二進位轉文字訊息

用途是把接收到的 SL v1 二進位資料，轉為既有接收程式能讀取的序列文字。
原始檔和衍生檔分開保存。使用 BalloonReceiver 時，在 Data From File 選 SerialPortRx.log。
輸出為 ASCII，每行以 CR LF 結束，沒有表頭、時間前綴或 CSV 欄名。

## 轉換契約

[自訂 $Science 與自動格式廣播](auto-schema.md) · Arduino 範例 AutoMessage。先寫文字，再只改 BINARY_MODE 切換二進位。

- `$Temp` 依來源 ID 取百分之一度的有號溫度，輸出兩位小數。預設 18。
- `$ADC` 使用通道 0 至 6 的七組倍率、偏移，按順序輸出兩位小數。
  七路不齊或無校正時略過。示範的 0.0025 倍率只用於內建合成封包，不能套到實測。
- `$GPGGA` 需有效定位與時間。座標轉成度分，使用 UTC、海拔與 NMEA XOR 校驗碼。
- 預設 interval 為 0，逐個有效資料封包輸出，直接壓縮批次使用最後一筆。
  支援 1、2、5、10、30、60 秒視窗，從第一個有效框開始，按時間窗與類型取末筆。
  末筆失效便省略該欄，不以零或較早的讀值代填。收訊中最後一個時間窗仍可能改變。
- 跳過重複、逆序、損毀、控制與修復封包。不同任務 ID 請分檔。連續任務的 32 位元時間可回繞。
  這不是完整量測重建，請保留 RX 原始位元組。姿態、IMU、自訂通道等未映射的欄位不輸出。

## 程式介面

~~~js
import { messages } from "./client.mjs";
const convert = await messages(wasmBytes);
const report = convert(binaryBytes, { interval: 1, temp: 18 });
const serialText = report.raw;
~~~

Rust 使用 `satelink::messages::convert(&bytes, &options)`，options 為含 interval 和 temp 的 JSON 物件。
可再給 calibration，其值是七組 [倍率, 偏移]。CLI 的 --calibration 也接受同一個 JSON 陣列。
CLI 只把原始文字寫到 stdout，統計與錯誤寫到 stderr。沒有可轉換資料時回傳錯誤。

raw 是供序列重播使用的完整字串。parts 為時間與大小分段，timeline 為毫秒、位移和長度。
gps 是舊式另存格式，含補零欄位及舊校驗碼，不可拿它取代 raw 中的原始 GGA 行。

## 驗證紀錄

以 0、999、1999、3000 ms 的四筆資料測試，逐封包輸出四行，每秒取末筆則有三行。
因此預設逐封包，降採樣必須明確選擇。
建置時自動檢查原生與 WASM 輸出、換行、校驗碼、重複、損毀、跨任務與 ADC 校正。
另以應用端保存的 84 份參考檔雜湊獨立比對，結果全數相符。未重新執行原版 EXE。
通用核心與持續整合不依賴應用端的資料。
