# 版本與提交對照

[開發年表](project-log.md) · [重跑實驗](replay/README.md)

這條歷史由 20 筆原始提交重建。每一筆的 Reconstructed-From 記錄來源識別碼，原作者與作者時間沿用開發時的資料，提交時間為重建時間。公開提交使用 GitHub noreply 信箱。

- 0.1–0.15 從各版抽出 Arduino 原始碼與範例。統一命名空間、以等長 PROBE 標頭替換舊範例標頭，並把應用專用的事件判定與優先權替換為通用預設。
- 0.16–0.17 加入當時的 Rust 與 WASM 原始碼，改用獨立合成輸入和建置流程。上述版本供追蹤開發演變，並非當年的逐位元組發行包。
- 0.18、知識庫與重跑套件三筆保留當時完整檔案樹。原始識別碼僅供溯源，請用公開提交欄切換版本。早期依賴特定應用的資料與整合測試不隨本庫發行。

| 階段 | 公開提交 | 來源識別碼 | 變更 |
|---|---|---|---|
| 0.1 | [d00f01a](https://github.com/timcsy/SateLink/commit/d00f01a01f5314674cf7e17e385140661d4a85ff) | 89d5322 | Introduce text and binary temperature frames with independent batches |
| 0.2 | [a3f8a57](https://github.com/timcsy/SateLink/commit/a3f8a57f2da2201eb7281a2908b72b637276f4fa) | 995c82d | Encode typed print calls directly and expose sampling policies |
| 0.3 | [cfe2dc8](https://github.com/timcsy/SateLink/commit/cfe2dc8be9b3473e2b44dd8108930275ce88684e) | 2f1d39b | Add the Telemetry API, debug output and rate control |
| 0.4 | [d6d80c6](https://github.com/timcsy/SateLink/commit/d6d80c615628616f28b472602afe52c0f44dbb6d) | 2669946 | Reduce encoding cost and optimize sample timing |
| 0.5 | [0b3542a](https://github.com/timcsy/SateLink/commit/0b3542a939c5df36cfc9ad74a64a376ced9ba20f) | 9efcc3e | Add lossless packed temperature batches and second differences |
| 0.6 | [26c5b99](https://github.com/timcsy/SateLink/commit/26c5b99580a9e3b655b1a04f820215510682af19) | 35a9a15 | Encode independent multi-rate sensor streams with column packing |
| 0.7 | [004b17b](https://github.com/timcsy/SateLink/commit/004b17b5e01065d4fc52e7a4eae45b2d208aa70a) | fb7349f | Archive raw samples before bandwidth-aware scheduling |
| 0.8 | [361d57f](https://github.com/timcsy/SateLink/commit/361d57f39a5544902eaa41c578ea936a6bb147ec) | e57999b | Add delayed replay, XOR parity, redundancy and rate estimates |
| 0.9 | [e791560](https://github.com/timcsy/SateLink/commit/e791560e82a2b81916642e56fb9ede4154c0197f) | 7df8929 | Implement selective repeat for missing event batches |
| 0.10 | [9995948](https://github.com/timcsy/SateLink/commit/999594856726fc0ffef8e514fddef84af2c7a297) | e879f5f | Reserve positioning bandwidth and add hybrid fallback |
| 0.11 | [af5ac1a](https://github.com/timcsy/SateLink/commit/af5ac1aa5f7177ed383b2abcd75d36c0119c8e0a) | 29b3352 | Adapt redundancy to simplex link conditions |
| 0.12 | [343c443](https://github.com/timcsy/SateLink/commit/343c44396c0fb19b6d13855d2472dc7f40e9261b) | 97e3c9c | Add systematic fountain recovery over GF(256) |
| 0.13 | [86b0cb0](https://github.com/timcsy/SateLink/commit/86b0cb0da71c0194904ff28c6687f41ffc14c280) | dc0633b | Interleave sliding windows across interruptions |
| 0.14 | [4dbe70d](https://github.com/timcsy/SateLink/commit/4dbe70d71ba94bb6353d5c9f3236fd6c51ddbedd) | 3e730e1 | Layer fountain repair with unequal protection |
| 0.15 | [3fbbf2a](https://github.com/timcsy/SateLink/commit/3fbbf2ab2f527d313ad38fd41d7acc50e01fe77c) | 2e0c984 | Deliver progressive event outlines before refinement |
| 0.16 | [cb5e2ca](https://github.com/timcsy/SateLink/commit/cb5e2ca07d858f019851eeedcb12372cf9b2eb84) | b491cac | Add custom scalar channels and the Rust and WebAssembly receiver |
| 0.17 | [af9ea34](https://github.com/timcsy/SateLink/commit/af9ea34e1d93ee3b6da8a351b7f84daeaad1ce87) | 715bdc6 | Support feedback, reconstruction and browser persistence |
| 0.18 | [2edde8b](https://github.com/timcsy/SateLink/commit/2edde8bc0f3dab13d67b4cb1828cdbc1629f6599) | e7a6939 | Expose configurable profiles and ship an independent station and simulator |
| 工程紀錄 | [1d1a1a3](https://github.com/timcsy/SateLink/commit/1d1a1a38a31a12a4f4b78b5b7702869694a01682) | 527a641 | Document engineering decisions and experiment history |
| 重跑套件 | [313fdab](https://github.com/timcsy/SateLink/commit/313fdaba4c3e9c3dc3faa1c23f6e91742cb98a6b) | d43c883 | Add synthetic AVR, compression and transport regression suites |
