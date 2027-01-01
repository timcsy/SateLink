# 如何獨立重跑歷代實驗

[實驗結論](README.md) · [測試程式](../../tests/research/) · [執行腳本](../../tools/research.sh)

只需此儲存庫，沒有外部資料檔、舊版執行檔或 Python 相依。以下在專案根目錄執行。主機需 POSIX shell、C++11、Rust、Node.js 22 以上、zip。完整版另需 Arduino CLI、arduino:avr 與 simavr。基準環境為 macOS arm64、Node 24.20.0、Rust 1.94.0、Arduino CLI 1.5.1、AVR 1.8.8，測試程式以 C++ -O2 建置。模擬器的計時與程式大小會受編譯工具版本影響。

~~~sh
rustup target add wasm32-unknown-unknown
arduino-cli core install arduino:avr@1.8.8
tools/research.sh
node tests/research/compare.mjs
~~~

只測主機、Rust、WASM 與傳輸時可省略 Arduino 工具。手動 CI 也使用這兩行。

~~~sh
tools/research.sh --host
node tests/research/compare.mjs --host
~~~

新資料只寫入 dist/research，請勿讓兩份腳本同時寫同一個目錄。比對逐欄檢查 CSV，只要有差異便回傳非零狀態並印出前幾筆位置。先查變因再決定是否另建新版基準。若只想檢查個別實驗，先完成一次主機建置，再由根目錄執行下表的指令。

| 實驗 | 指令 | 基準與單位 |
|---|---|---|
| 早期九種介面 | node tests/research/avr.mjs | [avr.csv](avr.csv)，cycles、Flash B、全域 RAM B 及對 0.4 的差異 |
| 定點溫度、五路與噴泉計算核心 | node tests/research/cores.mjs | [cores.csv](cores.csv)，BLOCK 每 tick 0.5 µs，其他每 tick 1 µs。E4 是四秒總長，RESULT、SLIDE、LAYER 的大小為物件 B，mode 標示該次編譯版本 |
| 產生、排程、解碼 | (cd dist/research && ./source && ./edges && ./schedule) && node tests/research/check.mjs | [compression.csv](compression.csv)、[schedule.csv](schedule.csv) |
| 主要傳輸試驗 | node tests/research/run.mjs | [runs.csv](runs.csv)，3,490 次 |
| 固定等待試驗 | SL_HOLDOFF=1 node tests/research/run.mjs | [holdoff.csv](holdoff.csv)，280 次 |
| 彙總兩個傳輸檔 | node tests/research/summary.mjs | [summary.csv](summary.csv)，116 列 |

## 真值與傳輸的分界

- [合成器](../../tests/research/source.cpp) 使用種子 12345，三路溫度為斜坡、三角波與小雜訊。五路依序為 1、5、4、50、25 Hz，含無定位、品質失效、時間抖動與三軸短暫振動。五路採樣 1,800 秒，第 0 秒開始，不含右端點。RawLog 在 AUTO 組批前另存每筆量測。[JS 核對器](../../tests/research/check.mjs)獨立算出預期整數，並要求原生與 WASM 的 CSV 完全相同。
- [邊界測試](../../tests/research/edges.cpp) 覆蓋 2–32 筆、四策略、24 種時間與數值變化，加入 32 位元時間回繞、極值和短寫。另在解碼器前翻轉一個位元，檢查跳過的位元組數並比對剩餘資料，再測尾框截斷。
- [長排程](../../tests/research/schedule.cpp) 對五路資料各用 FIFO 與合成政策。192、384、768、1536 B/s 或每分鐘 1024/256 輪替，輪替組在 600–620 秒歸零。掉包 0、10、30%，三個 15 秒事件共 3,375 筆，尾端排空三秒。包含品質旗標失效的紀錄。此輪與舊 31 分鐘含背景流的負載不同。
- [傳輸試驗](../../tests/research/run.mjs) 重新產生 236 秒、20,060 筆五路來源，加四秒排空。舊報告記載 20,080 筆且另有背景流。30.410 秒觸發，前五秒至後十五秒共 1,500 筆，核心前後各 1.5 秒共 225 筆，區間排除右端點。每個一秒格兩路均至少一筆才算覆蓋，至少 16 格且包括 −1、0、+1 秒才算輪廓達標。用真值觸發時間計分，不要求事件通知已抵達。
- [C++ 信道](../../tests/research/radio.cpp) 每 10 ms 補額度，封頂 256 B，先阻擋超額與斷訊框，再抽樣整框掉包。每 500 ms 將收到的資料交給真正的 WASM 回報器。各策略面對相同情境與起始種子，排程不同會使丟失的封包不同。各次接收資料逐列比對來源，不准新增值或重複計數。沒有模擬半雙工搶占、天線、實體 SD 延遲與電池。

## 傳輸欄位

- mode 9 是 FIFO，0 是通用優先排程，8 是估速，1、2、4 各自在估速上啟用 XOR、副本、回補，7 合併三者。23 選擇性重傳，55 Hybrid，119 自適應，247 固定噴泉，503 固定噴泉延後至 90 秒，759 滑動，3831 與 1783 分層分別等 60、80 秒，5879 漸進。策略比較也含排程與冗餘變化。
- rate 為 B/s，0 表示 1536 與 384 每 30 秒切換。loss、reverse 為正反向掉包百分比。reverse 101 表示 60–120 秒無回程，102 永久阻斷 E9，103 僅在同一時段阻斷 E9。start 為毫秒，gap 為秒，seed 為通道種子。grid 固定從 25.4 秒起遮蔽 0、20、60 秒。零掉包用一個種子，其餘用三個，先按條件平均再等權計分。其餘各組逐試次等權。
- dev、holdout 情境種子 130013、130014，各 160 組，起點 0–130 秒，長度四檔 1–110 秒。long 種子 140042，61–90、91–110、111–130 秒各 48 組。cut 種子 150015，第 31–239 秒隨機永久斷訊。late 固定從第 130、160、190 秒失聯。example 為固定截點。fixed 各組使用種子 4–13。亂數為 32 位元線性同餘，與早期程式不同。
- gps 計直接定位批與批末一秒內送出的快速副本，依批末時間去重，每批四筆，分母 236，含無定位狀態。p95 為直接定位批末到排程送出延遲 ms。event、core、samples 是還原筆數，coverage 是雙路覆蓋秒格，outline、complete 是 0 或 1。
- efficiency 為去重還原的原框總長除以 tx + up，含 CRC。上下行嘗試量都含失敗傳送。rx 為下行實收，repeat 為重複原始量測的發送框量，parity、copies、replay 為修復、副本與回補相關框量，單位 B。packets、blocked、lost 為框數，reads 為模擬日誌讀取次數。inventory 為清單 B，pages、ack、asked、retry、abandoned 為回補狀態計數。接收端確認與發送端收到確認可能不同。
