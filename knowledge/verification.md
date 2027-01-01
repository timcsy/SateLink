# 驗證指南

[知識庫](README.md) · 現行 0.18 路徑。早期報告中的 Python 指令僅供查考，舊模擬器和資料集未隨核心發行。

## 只用核心重跑

在專案根目錄準備 Rust、C++11、zip、Node.js 22 以上。第一次使用需安裝 WASM 目標。離線頁測試另需 Playwright 和 Chromium，板卡編譯需 Arduino CLI、arduino:avr 及 unzip。

~~~sh
rustup target add wasm32-unknown-unknown
tools/build.sh
dist/satelink dist/full.bin > dist/full.csv
node tests/browser.mjs
tools/boards.sh
~~~

| 證據 | 應觀察到的結果 | 仍無法證明 |
|---|---|---|
| [C++ 合成器](../tests/encoder.cpp) 和 [跨平台比對](../tests/check.mjs) | 20 秒振動、兩個三軸通道，1 Hz 共 40 筆，10 Hz 共 400 筆。原生與 WASM 資料列一致。翻轉位元後可檢出錯誤。 | 兩個後端共用解析器，彼此相同仍可能同時有錯。 |
| 自訂通道 128 | 32 筆逐筆核對預期值，含 int32 上下界、毫秒回繞、失效旗標。 | 無法驗證實際感測器的校正。 |
| [瀏覽器](../tests/browser.mjs) | 離線頁、檔案輸入、文字模式、匯出、模擬串列及窄螢幕通過。 | 未涵蓋真實 USB 斷線、驅動或系統授權。 |
| [Arduino 編譯](../tools/boards.sh) | 0.18 基準 31 組，含 Uno、Mega、兩種格式及傳輸策略。 | 全域 RAM 不含堆疊峰值。編譯不代表達到即時時限。 |

獨立性檢查可在乾淨的 Git 工作樹執行下列命令。只會取出已提交的檔案。確認沒有相鄰應用、舊 dist 或 target 仍能成功。

~~~sh
work=$(mktemp -d)
git archive HEAD | tar -x -C "$work"
(cd "$work" && tools/build.sh)
~~~

## 要改傳輸策略時

1. 凍結輸入，先比較原始採樣紀錄，再比較選入傳輸的樣本。雜湊排序只能檢查內容與重數，另驗證採樣順序、時間回繞、遲到與重複資料。
2. 舊策略與候選策略使用相同通道條件，分開保留開發種子與未見種子。即使種子相同，排程不同也會使遺失的原始樣本不同。
3. 分別報告有效期限內的到達率、事件窗口有效原始筆數比例、覆蓋時間格數、全部還原次數。說明斷訊後未送出的樣本是否計入分母。不能用插值補滿分數。
4. 比較新增有效資料位元組與所有嘗試傳輸位元組，列清回報、校驗、重複、副本和標頭。另記錄儲存讀取、運算時間、記憶體與實測能量。至少保存一個退步案例。

## 歷代實驗的通用重跑

[重跑指令與欄位](replay/method.md) · [基準和反例](replay/README.md)。通用實驗直接使用目前的 C++ 發送程式及 Rust / WASM 接收端，搭配合成來源。各歷史報告中的舊指令保留供查考。請在改版前先跑一次基準，改版後逐欄比較。
