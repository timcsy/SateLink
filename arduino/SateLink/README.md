# SateLink Arduino

安裝 SateLink.zip，從 TelemetryBasic 開始。BINARY_MODE 選擇文字或 SL v1，接收端需獨立選擇相同格式。
預設文字為 SENSOR,序號,TEMP,數值，另有 PlainTemperature。自訂標頭可在建置時設定 SATELINK_PREFIX，含尾端逗號。傳送端的 print 字串必須吻合。
Signal 示範通道 128–255 的 int32 原始量測，MultiSensor 示範共用序號和分頻。
保留原始時間、有效旗標及單位，接收缺值不能以零代替。機上存檔由應用端負責。
策略由應用端選用，SATELINK_POLICY_HEADER 與 SATELINK_TEXT_EXTENSIONS 允許外部提供策略與文字介面擴充。
