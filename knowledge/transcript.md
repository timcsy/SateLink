# 同一個輸出程式，兩種傳輸模式

先確認感測器本身提供什麼，再決定學生要印出的欄位。保留原本串口的 begin、讀取與校驗。把輸出送往 Telemetry，模式 0 印文字，模式 1 送 SL v1。

~~~cpp
#include <SateLink.h>
#define BINARY_MODE 0
void setup() {
  Serial.begin(115200);
  Telemetry.begin(Serial, BINARY_MODE);
}
void loop() {
  Telemetry.println("PONG");
  Telemetry.printf("X=%.3f Y=%.3f\n", 1.25, -2.5);
  Telemetry.poll();
  delay(1000);
}
~~~

對實際接收字串用 println(line)，避免把外來文字當 printf 格式。逐字傳入可用 write 或 print(char)。LF 完成一行，結束前用 flush 送出未換行資料及批次。迴圈應定期 poll。讀取命令仍用原本的 UART。開啟 Schema 回傳時，不要讓其他讀取者競爭同一輸入。這是輸出介面，print 回傳布林狀態，write 回傳長度。應檢查錯誤和短寫。

## 選擇方式與保真

- 保留溫度及分欄 Auto Schema，格式快取、同步、輪播、FOR 不變。整行以 $ 加名稱開頭且全為可逆十進位欄位的 CSV 也可進入 Schema。含前導零、空欄、文字或科學記號的整行走位元組路徑。不把座標小數位轉成浮點後再猜原文。
- 自訂格式超過描述容量時，從已編碼欄位還原前綴，再改用位元組。保留 HEX、一般字串、UTF-8、空行和原始換行。printf 用本機 snprintf，192 B 以內用堆疊，超過時暫時配置，最多 4096 B，超出會回報 TooLong。浮點格式可用性依板端 C 函式庫。歷史溫度 printf 保留自動換行。一般 printf 須自行給換行。無任意格式字串編譯快取。
- 0x70、品質 1 使用獨立序號，payload 依次是 flags、未打包長度、內容。bit 0 開啟半位元組編碼，0 到 14 對應數字 0–9、逗號、點、負號、CR、LF，15 跟兩個半位元組表示任意 byte。高位先行，最後空半格填零。只有更短時才使用。bit 1 表示延續上段、bit 2 表示還有下一段。一般發送端每段 132 B，AVR 80 B，接收上限每段 192 B、整筆 65536 B。缺段不拼接。
- 單段且 CRLF 結尾的 GP／GN GGA、RMC 以 bit 3 標示，bit 4 選 GN，bit 5 選 RMC。長度只含移除七字元標頭與 CRLF 後的主體。原始 checksum 保留，依資料內容判斷定位品質由應用負責。
- 接收端逐來源處理，等待格式的即時佇列最多 256 框，近期去重 512 筆。遲到格式可解開先前資料。離線 messages 先收格式再展開。非 UTF-8 資料以 octets 或原始下載為準，畫面可能顯示替代字元。完整 capture.bin 才含封包、品質與時間。固定溫度以 sequence_prefix 選定先前約定的格式，不能由舊封包反推任意原始字串或還原量化前精度。

## 此次實驗

執行 tools/build.sh，或在建置後執行 node tests/transcript.mjs。初版半位元組打包提前結束造成 324 筆無效，改為確認已走完整筆才採用壓縮。現行測試對照主機 Print 的 81,712 bytes，Rust CLI 與 WASM 皆逐 byte 相同，含任意 bytes、跨段、換行、Unicode、浮點邊界、時鐘回繞。另測缺段、重複、CRC 損毀，不能保證掉包仍可恢復。

在本機執行 sh tests/paths.sh 0098d0f，C++11 -O2，5 回各 100,000 筆，主機模擬串口含輸出雜湊的中位數。單位為 ns/行。前後三組既有路徑位元組總量及輸出雜湊一致。

| 路徑 | 0098d0f | 新版 |
| --- | ---: | ---: |
| 文字溫度 | 119.12 | 125.39 |
| 二進位溫度 | 69.72 | 79.91 |
| 自訂分欄 | 233.82 | 238.65 |
| 整行 GGA | 全部拒收 | 479.54 |

主機 sizeof(Channel) 從 144 到 280 B。曾採 192 B 緩衝時為 344 B，縮為 132 B 後仍可容納 127 字元加 CRLF。這不是總 RAM 或實板結果。未量測 MCU 週期、Flash、堆疊和 UART 等待。短文字可能比原文更大，使用前量測資料率。

## Same-tick bursts

After begin, opt in with Telemetry.groupLines(). Call Telemetry.poll() at the end of each burst before sleeping, and flush before shutdown. The default stays immediate. Only generic byte lines share a record, with the first write's millis timestamp. A change of tick between lines, a switch to typed samples, or capacity pressure drains the buffer. A long line can still be fragmented. Losing a grouped record loses every line inside it. Use immediate mode for commands and independent critical messages. No wire or decoder version change. Consumers interpreting measurements must process every newline in a record.

Host test: sh tests/paths.sh 427edb1, five alternating runs of 100000 lines. Channel 280 to 272 bytes on this ABI. GGA median 497.54 to 377.04 ns using bulk Print writes and constant header CRC. No Teensy measurement. Run tests/transcript.mjs with the rebuilt fixture for both modes.

## 自動辨識一般文字格式（描述版本 2）

保留既有 SL v1、固定訊息、以 $ 起頭的描述版本 1 和 0x70 原文。新描述以 2 起頭，內含完整行尾，接受 TAB、CR、LF 和可列印 ASCII，最末必須是 LF。只把可精確重建的十進位數字換成既有欄位記號。直接讀取 Print 已輸出的字元，前導零保留成字面內容，負零仍有符號。不會取回列印前已經捨去的精度。文字中的數字不自動賦予物理意義。

一般文字先用原文送出。重複格式先比較原文封包與簡短欄位的大小。低頻以四筆及五秒格式公告成本預估是否值得切換，首份公告送一次，未確認時按既有五秒或 48 筆門檻重送。丟掉唯一公告又在下次重送前停機，這些欄位會待解，須保存 RX。高頻沿用啟動同步與降級。相同格式、間距最多 150 ms 才嘗試批次，一包最多四列、時間窗 300 ms。輪詢與停止前排空由程式負責。舊接收器在 include 前設 SATELINK_INFER_LINES 0，AVR 與關閉同步的歷史組態預設停用。沒有改變描述版本 1 的同步規則。

tools/build.sh 會執行 tests/inferred.mjs。無反向通道的變動整數、負零、補零、混合行尾、未知文字與時鐘回繞共 1304 行，文字 46852 B、舊版 76604 B、新版 14684 B。普通、差分、位元打包差分、FOR 的等間距批次各 1、1、242、75 包。CLI 和 WASM 回復原文一致。缺一批或校驗失敗只丟該批，其後樣本仍正確。缺所有格式公告時待解。中途開始的檔案靠後續公告離線還原。主機 ABI 的 Channel 維持 272 B，AutoSchema 640 → 672 B，未含堆疊。關閉新功能的輸出與 1568ec9 此組測試逐 byte 相同。
