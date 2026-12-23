# Windows Excel分析台帳の入力契約（P0調査）

## P1静的ブック：検査済み5CSVの文字列閲覧

作業ID `staff-20261122T030436Z-excel-workbook`。[本人のP1・Excelダッシュボード依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)のうち、既存5CSVから `.xlsx` を生成する入口を加える。作業開始mainは `72ed133e99fda9cecdbb9fcc697fd12a1a5e2a1e`（2026-11-22T03:01:05Z）。CSV生成・受取・Power Queryを作り直さず、`scripts/build-excel-workbook.cjs` が既存 `verifyBatch` を使って**展開済み8fileの1bundle**を読み取る。既存受取rootやreceipt付きfolderを直接渡さず、artifactの元8fileを入力にする。

```mermaid
flowchart LR
    A[同じrunの元8fileと外部status SHA] --> B[既存receiverの全検査]
    B --> C[固定builder refと実行code bytes照合]
    C --> D[Dashboardと5CSVの静的閲覧sheet]
    D --> E[入力とcodeを再検査]
    E --> F[管理root・Git外へ新規xlsxを排他作成]
```

Node 20以上とGitだけを使う。npm/pip依存・新サービス・workflow・cronは追加しない。実行するhelperと `receive-excel-csv.cjs` のbytesが、指定した `--builder-ref` の同名Git blobと作業treeの両方に一致し、そのrepoのHEADが指定refであることを検査する。単に新しいrefの文字列を記録して、dirty codeを反映済みと扱わない。テストは小さい合成repoへ対象codeをcommitして実行できる。

```sh
node scripts/build-excel-workbook.cjs \
  --input-dir /controlled/extracted-eight-file-batch \
  --output /controlled/02_Excel分析/frozen-view.xlsx \
  --status-sha256 <正規runログで確認した64桁SHA256> \
  --source-ref <元データ40桁SHA> --code-ref <CSV生成code40桁SHA> \
  --builder-ref <今回のhelperを含む固定HEAD40桁SHA> \
  --date YYYYMMDD --run-id <元run番号> --run-attempt <元attempt>
```

`/controlled/...` は利用者の実パスではなく説明用の例。親folderは既存で、単独担当が管理するローカル領域を使う。入力内、Git管理下、既存Excel受取root、receipt/backup管理folder内への出力、既存file、symlink/junction経由のパスを拒否し、出力を上書きしない。元の8fileは書き換えず、作成直前に全bytesとcodeを再検査する。書込失敗時は今回新規作成した不完全fileだけを削除する。共有writerとの競合やWindowsのfile lock挙動を検証済みとする仕組みではない。

ブックは `Dashboard` / `coverage` / `races` / `tickets` / `boats` / `manifest` の6閲覧sheetで、header固定とfilterを持つ。CSV全セルを**文字列**として保存し、元header・全行・順序・alias・区分・先頭0・ISO時刻・JSON・安全化apostrophe・空欄・`0`・`false`・負STの表記を維持する。Excelの15桁数値制限で元値を丸めず、空欄を0に変えない。数値計算用の型付き取込は既存Power Queryの別経路であり、このブックから成績を新計算しない。

Dashboardには元statusの全field/診断・各表件数・source/code/run・元8fileのSHA256/bytes、ブック生成時刻とbuilder codeを載せる。元statusの `selectedAtUtc`、原本保存時刻、CSV生成/完了とブック生成時刻は別fieldのまま。各表の異なる母数、元の結果状態とCSV検査状態、欠測・除外を混合しない。`model-input-not-actual-purchase` は実購入損益ではなく、固定snapshotのpendingを今回の精算結果や最新状態へ読み替えない。精算・的中率・回収率・研究採用の再計算は行わない。

Excelの1cell上限32767 UTF-16 code unit、不正XML文字・孤立surrogateは切り詰めず停止する。OOXMLのliteral `_xHHHH_`、CR/LF/tab、XML文字を元の文字列へ戻せるよう保存する。ZIP_STORED形式で最終64MiB以内に制限し、数式・外部link・macro・接続・自動refresh・Power Queryを生成しない。保存した公開出典URLもクリック可能な外部linkへ自動変換しない。

検査は合成fixtureの全CSVcell読戻し、Python標準 `zipfile` のCRC検査・XML parserによるrelationship/part/文字列照合、改変拒否・パス保護・dirty code拒否・失敗時cleanupを既存軽量Phase5へ追加する。Pythonは検査側のみで、製品helperはNode/Git以外を要求しない。Linuxで正しいxlsxを生成しても、Windows Excelでの開閉・実表示・Power Query更新・PC配達は未確認のまま。次は既存Windows接続が使える時、同じ固定batchとブックを開き、6sheetの件数・出典SHA・空欄/0/false・保存後の再読込を照合する。

[Issue #1503](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503) の本人依頼と、同Issueの[優先順位](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)・[Windows共通管理方針](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056678270)に対応する。作業IDは `staff-20261121T125937Z-excel-data-contract`。

調査の固定入力は [main `e31a5a3f1198b00bfe85e1ebd51074173065e7ab`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/tree/e31a5a3f1198b00bfe85e1ebd51074173065e7ab)（commit生成 2026-11-21 12:59:19 UTC / 21:59:19 JST）。以下の出典ファイルリンクはこのcommitに固定し、数・保存時刻も同commit時点の記録を指す。更新中のmainや当日の全開催の現在値へ読み替えない。

このP0調査では、既存データの配置と欠測検査のギャップを確認し、次工程のCSV契約と取込手順を定義した。P0時点ではCSVエクスポータ・Excelブック・更新接続は未実装だった。後続のCSV試作は末尾の「P1初回」を参照。Windowsのclone、保存先、Excelの版、Power Query、実機更新は未確認であり、PCへ書込み・追加契約・常駐エージェントの導入を行っていない。

## 先に確定した境界

- 原本とクラウド処理は既存GitHub/APIを正本とする。CSVとExcelは読み取り専用の派生物。予想・買い目・過去結果・会計・価格・公開・認証・研究採用gateを変えない。
- 日次予想の直下JSONだけを完全原本とみなせない。圧縮archiveとmetadataを照合してから読む。indexや画面の件数にも保持上限がある。
- 日次健康チェックの成功は、全レース・全列・展示・公式払戻の整合成功を意味しない。既存結果照合の対象にならない欠測を、CSVへ0や外れとして落とさない。
- Excelでのレース母数と券数、中心・追加・参考、方式世代、モデル収支と実購入損益を分ける。研究保存と本番採用を分け、封印済み研究を再開しない。

```mermaid
flowchart LR
    A[固定Git SHAの原本・archive] --> B[metadata・hash・対象期間を照合]
    B --> C[予想時点を保持して結果を別に結合]
    C --> D[派生CSVとmanifestを検査]
    D --> E[Windowsの非公開作業フォルダ]
    E --> F[Excel Power Queryで更新]
    F --> G[件数・欠測・原本SHAを照合]
```

CSVの生成・受取用CLIとPower Query入口の実装状況は末尾のP1各節を参照。Windows上の受取・Excel更新・自動配達の成功は、この図や実装の存在だけでは証明しない。

## 実保存先・形式・周期・保持

| 対象 | 保存先と実装 | 形式・時刻と役割 | 既存周期・保持上の制約 |
| --- | --- | --- | --- |
| 日次予想 | [`data/predictions/`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/tree/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/data/predictions/)、[`collect-predictions.js`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/collect-predictions.js) | 日付JSONの `runs` / `predictions` / `verificationPredictions` / `shadowV2Predictions`。`raceKey`、`selectedAt` / `capturedAt`、`deadlineAt`、予想方式と `preRaceConditions` を保持 | [`collect-predictions.yml`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/.github/workflows/collect-predictions.yml)：JST06:45、07:00〜22:45の15分間隔。予定周期と実際の保存成功は別。run履歴は日次最大100、runKey置換、primary/verificationはraceKey更新であり、全取得時点の永久保存を保証しない |
| 大きい予想原本 | `data/predictions/source-archives/YYYYMMDD.json.gz` と同 `.meta.json`、[`daily-prediction-source-archive.js`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/daily-prediction-source-archive.js) | metadataの `sourceUpdatedAt` / `generatedAt` / `sourceBytes` / `archiveBytes` / 両SHA256。既存 `readPredictionSourceArchive` が構成・圧縮bytes/hash・展開bytes/hashを検査する | archive/meta片方だけなら停止。両方なしと片方欠損を区別。復元は一時領域に限定し、Git原本を書き換えない。既存raw保存上限とGit blob上限に対応した保存であり、独立バックアップではない |
| 表示用予想index | [`index-manifest.json`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/data/predictions/index-manifest.json)、`index-shards/`、[`build-prediction-index.js`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/build-prediction-index.js) | manifest `generatedAt`、`sourceRecordCounts`、隔離数、保持上限。表示用の圧縮・隔離後データ | run100 / primary100 / verification300 / shadow600の保持上限。index件数は日次原本の全件数でもunique race数でもない |
| 公式結果 | `data/results/YYYYMMDD.json`、[`collect-results.js`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/collect-results.js)、[`api/result.js`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/api/result.js) | 日付、`collectedAt`、`venues`、`races`。各行 `date/jcd/raceNo/source/resultUrl/checkedAt/resultAvailable/status`、3連単・払戻・着順・ST等。失敗行と未確定・不成立を保持 | [`collect-results.yml`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/.github/workflows/collect-results.yml)：JST23:30 / 00:15。既存の最新結果保持merge・source checkpointを使用。受渡しartifactは3日。Gitにある期間と保持保証・復元試験は別 |
| 展示の別保存 | `data/site/before/YYYYMMDD.json`、[`collect-before.cjs`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/data-site/collect-before.cjs) | `schemaVersion=1` / `kind=boat-data-before`、日付、`generatedAt`、`races`。行の `savedAt`、艇ごとの展示・展示進入ST・水面等。詳細は下記 | [`build-boat-data-before.yml`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/.github/workflows/build-boat-data-before.yml)：JST09:00〜21:40の20分間隔。50分の窓、締切余裕60秒、完全な展示を保存すると再取得停止。全開催・全R取得の保証ではない。当該経路に期間削除は見当たらないが永久保持・独立backupを保証しない |
| 出走表等の別保存 | `data/site/days/YYYYMMDD.json`、[`collect-day.cjs`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/data-site/collect-day.cjs) | 日付別の開催・R・艇と平均ST等。`savedAt` は収集開始の一括値で個別HTTP取得完了時刻ではない | [`build-boat-data-site.yml`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/.github/workflows/build-boat-data-site.yml)：JST08:23 / 11:43。当日の後刻保存を締切前予想入力として使わない。展示別保存とは別の粒度・被覆範囲 |
| 連続成績 | [`continuous-performance-ledger.json`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/data/stats/continuous-performance-ledger.json)、[`build-continuous-performance-ledger.cjs`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/build-continuous-performance-ledger.cjs) | `generatedAt` / `diagnostics` / `policy` / `rows`。締切前原本と公式結果を結合し、保存中心券1〜10点を1点100円のモデルで集計。方式世代別あり | 既存結果処理で生成する派生集計。原本・全未確定・全券区分の代わりにはならない。行には原本blobや公式URLがないので原本joinが必要 |
| 研究・週次 | [`race-insight-report.json`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/data/stats/race-insight-report.json)、既存 `data/stats/*`、[`weekly-stats.cjs`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/weekly-stats.cjs)、[Issue #1442](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1442) | 方式・対象期間・母数・除外・`generatedAt`・採用可否を持つ既存保存結果を読む。研究値は `usableForPrediction=false` 等を維持 | [`weekly-stats.yml`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/.github/workflows/weekly-stats.yml)：月曜JST06:23、artifact90日、同じ週次Issueに保存。main上の研究JSONと最新週次返却の鮮度は一致するとは限らない。全期間再計算・新cronを追加しない |

## 固定入力で確認した量と小標本

巨大JSON・gzip本体は取得せず、Git tree / Contentsのsize metadataと小さい保存済みファイルだけを調べた。Contentsの1,000件上限を総件数として使わず、結果ディレクトリはGit treeの `truncated=false` を確認した。byte数は圧縮前・圧縮後・直下・subtreeを区別する。

| 観測範囲 | 確認値 | 限界 |
| --- | --- | --- |
| predictions直下 | 日付JSON114日（20260722〜20261121）、直下ファイル118、ディレクトリ3。直下ファイルの合計8,033,427,740 bytes | subdir・archiveを含まない。日次本体を全件読み込んだ件数ではない |
| 日次予想11/20・11/21 | 直下JSONは76,154,722 / 87,482,891 bytes。11/21のraw blobは `f6d80bd66ea22aa62dcabb14c95868c43474850b` | 両本体未取得。直下rawの大きさで完全性を判定しない |
| archive metadata11/21 | blob `3db91bd52ca632908dcdc23eea3e365c2cdce048`：source135,046,447 / archive8,908,737 bytes、sourceUpdatedAt11:17:30.778Z、generatedAt11:24:49.378Z | 直下rawとsourceBytesが異なる。今回gzipを展開・照合したとは扱わない |
| archive保存数 | `source-archives/` にgzip90個＋meta90個 | treeのファイル数。各gzipの復元成功や全取得時点の保存を証明しない |
| results subtree | 1,188日付JSON、20230722〜20261121、527,431,201 bytes。tree `de907e54f7e87adc1c3a02ea0cea3c114d5b81bb`、切詰めなし | 日付範囲に毎日漏れなく全レースがある証明ではない |
| stats直下 | 145ファイル＋1ディレクトリ、直下ファイル合計210,970,228 bytes | subdirを含まない。保存集計を再計算せずmetadataを確認 |
| 11/20公式結果 | blob `22ef3525de6d7bbb4f369e28d2283d1425d623a4`、370,308 bytes。収集2026-11-21T07:16:28.685Z、12開催144R、finished122 / void22 / pending0、complete=true | 24場すべてが開催した日ではない。voidを外れに数えない |
| 11/21公式結果 | blob `c4c3dcaf158e59adfc3db33ca39ff0c03faed7e3`、398,246 bytes。収集07:16:54.129Z、14開催168R、finished127 / not_finished41、pending41、complete=false | この保存時点の値。後刻の全結果完成へ読み替えない |
| 上記2日の結果整合 | 各日 `(date,jcd,raceNo)` 重複0、全行sourceはboatrace-official、resultUrl/checkedAt欠落0、finished行のtrifecta.payout欠落0 | 小標本2日だけの検査。全期間・全券区分の公式照合ではない |
| index manifest | blob `20f93004fe8d3e77f99ab19a59f411104b69da24`、generated2026-11-21T11:20:05.420Z。sourceRecordCountsのrun859 / primary475 / verification5742 / shadow6508、隔離1 / 8 / 3 | 元レコード数・隔離数・保持後件数・uniqueRace数を同一視しない |
| 連続成績 | blob `01b9714b4ec0fc361cd0404bfec435d1100b51f9`、1,913,995 bytes、generated2026-11-20T07:42:18.234Z。rows5010、canonical5090 / preDeadline5072 / 除外18 / official join5012、`missingPracticalTicketCount=2` / `invalidPracticalTicketCount=0` | 除外18の内訳：締切後capture6 / source-fetch5 / timestamp-missing7。現時点の全結果・実購入ではない |

鮮度の具体例として、mainの `data/analysis/hold-pickup-data-shadow-forward-v1.json` は2026-10-28T08:41:26.130Z・collecting/0Rだが、[週次Issueの返却](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1442#issuecomment-6904533594)は生成2026-11-16T01:09:17.539Z・checkpoint-reached/784Rだった。比較結果の保存場所・生成時刻を固定し、mainの古いJSONを最新の週次結果として表示しない。784R到達を本番採用と扱わない。

## 展示・ST・水面、APIと画面の出典

GitHub Pagesの公開アプリは [`js/api-origin-fallback.js`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/js/api-origin-fallback.js) を先に読み、`schedule/race/odds/result` の4公開routeをCloudflare Workers優先、Vercel fallbackへ渡す。他routeまで置き換わるとは限らない。[`seiseki.html`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/seiseki.html) は相対URLのledgerとrace-insight-reportを読み、画面の配信時点とGitの固定原本は別になる。

2026-11-21T13:06:45Zからの匿名GET観測では、Pagesのfallback scriptは200、Cloudflareの `race`（date=20261120、jcd=01、rno=1）は200・ok・6艇・展示進入6件、Vercelの同routeは402 `DEPLOYMENT_DISABLED` だった。これは過去レースを現在再取得した観測であり、当時の締切前原本や全API正常の証拠ではない。Vercel別repo側も読み取り照合したが非公開のため内容・値・コードを公開資料へ転載しない。稼働中サービスと公開repoの実装が完全一致するという主張はしない。

公開 [`api/race.js`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/api/race.js) は公式racelist/beforeinfoを読み、`fetchedAt`・出典URLと解析値を返す。raw HTMLのin-process opt-in、公開 `rawBeforeText` の最大5,000字plain text、parsed値は別物。APIキャッシュ当日15秒・過去 `s-maxage=86400` の設定は履歴保存の保持期間ではない。

展示別保存の行は `boats[{boat,exT,exRank,tilt,weight,propeller,parts}]`、`start[{course,boat,st,marker}]`、`weather{weather,temperature,windSpeed,windDirection,waveHeight,waterTemperature}`、`savedAt` と `deadline(HH:mm)` 等を持つ。平均ST、展示ST、実レースSTは別列にする。F/L等のmarkerを数値へ潰さず、`avgST=null` を0へ補完しない。compact保存には出典URL・raw hash・潮位がなく、公式HTML原文を完全保存したものとは扱わない。

- 固定mainのbeforeは20261109〜20261120の12日分、11/21なし。[11/20標本](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/data/site/before/20261120.json)はblob `3537e3f7e0bbe15e7b873043c29131d4cf67c149`、4,939 bytes、generated06:14:51.332Z、5R/30艇/展示ST24行、exT null1件、22-10は展示ST0行。5keysが同日dayの144keysの部分集合（unexpected0）であることを確認し、left join差分139Rにbefore行がない。収集条件外・未収集・取得失敗等の理由をこの差分だけでは区別できず、全開催収集済みとはしない。
- [11/21days標本](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/data/site/days/20261121.json)はblob `b8d69f8df51df9ee12f2635b24c028cdc6506add`、335,183 bytes、14場168R/1,008艇、avgST null39件。savedAtが締切以降の行は156/168であり、この日付別データを一律に締切前入力として結合しない。

事前入力の小標本として、`data/note-drafts/20261121/20261121-01-12-d611b8ba1a498d2bb2d341d4e68da8e9b073fdac8c4d98ec21d43a8592978e96.json`（2,408,036 bytes、末尾SHA256と実bytes一致）を確認した。同じ原本のpreRaceConditionsにsourceTiming=pre_deadline、officialResultUsed=false、sourceFetchedAt11:18:50.878Z、exhibitionSnapshot.capturedAt11:18:51.160Z、selectedAt11:18:51.280Z、締切20:35+09がある。snapshot単独では平均ST・今節ST・水面がそろわず、同じ原本のpreRaceConditionsを参照する。潮位null・tideStatus=unavailable・liveTideAvailable=false、公式平均スタート順位のgeneral-only-unconfirmed/referenceOnly=true等の制限も落とさない。平均スタート順位を平均STへ変換せず、別原本や後刻APIで欠測を埋めない。

## 既存の検査で分かることと不足

[`daily-health-check.cjs`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/daily-health-check.cjs) は主にworkflow履歴・直近成功・連続失敗・リレー等を判定する。チャッピーの日次原本について全24場の開催予定との突合、raceKey重複、艇別展示/ST欠測、出典URL、公式払戻欠測を直接走査していない。成功runがあっても、これらの完全性は未確認のまま。

[`analysis-input-contract.js`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/analysis-input-contract.js) はraceKey整合、primary優先、締切前時刻、公式出典・結果との結合を既に行う。schema4以降はsource/sourceFetchedAtを検査し、締切以降・capture後の取得、retrospective、結果利用フラグ等を除外する。この既存契約を再実装・緩和しない。一方、未開催との区別、取得対象全Rの被覆、平均ST・展示ST等の列別欠測、返還・同着を含む全券区分の会計をすべて保証するものではない。ledgerはjoin後かつ中心券1〜10点に絞るため、未joinの行はledgerだけでは復元できない。

default cohortの診断は、締切前適格だが公式結果にjoinしない件数を `unjoinedPredictionCount`、理由別件数を `unjoinedPredictionReasonCounts` に保存する。理由は結果fileなし・file内に対象keyなし・保存行が未確定等（`result-unavailable:<保存status>`、status未記録/不正型はunknown）・非公式出典・券不正を分け、異なる拒否状態が同じkeyに混在するときは `multiple-unjoinable-result-states` のまま原因を推定しない。各未join keyを1回だけ数えるため理由件数の合計は未join件数に一致し、有効な公式結果があれば拒否された重複行を数えない。補助の `unjoinedResultStatusCounts` は、未join keyのavailable falseな保存statusごとの件数で、同じkeyの同statusは1回だけ、複数statusはそれぞれに数えるため合計を未join件数とは扱わない。この追加診断は従来のjoin条件・phase6の判定や母数・会計を変えない。phase6のhealthy/coverage100はjoin済みの理論評価等に対する判定で、全開催の無欠測や未join行の精算完了を意味しない。既存snapshotに新診断がなければ未記録として保持し、差件数を一律に欠損・外れ・pendingへ変換しない。

[`match-predictions.js`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/e31a5a3f1198b00bfe85e1ebd51074173065e7ab/scripts/match-predictions.js) は保存予想とresultAvailableな結果をraceKeyで照合する。無効・未確定行、欠けた入力を「0円の外れ」へ一括変換する契約として流用しない。既存の集計列に0へのフォールバックがあっても、CSVでは元値と欠測状態を保持し、別の監査列で表す。

次工程の欠損検査は、対象日の公式開催予定→R→保存予想→展示→結果のcoverage表を起点にする。24場×12Rを一律に期待件数にせず、非開催と予定未取得を区別する。初回検証は小さい固定fixtureと直近1日で行い、全期間の再計算をWorkへ持ち込まない。

## 最小CSV契約案（P0時点、後続実装はP1初回を参照）

契約名は `excel-csv-contract-v1-draft`。最初は明示した直近日付範囲だけを一時領域へ出力し、監査合格後に同じ世代のファイル一式を置換する。日次原本やCSVを無差別にGitへ追加しない。既存実行経路へ載せる場所・容量・実行時間の確認は、エクスポータ検証後の工程とする。新しいcronを作らない。

| 派生表 | 1行の粒度・キー | 必須の主な列 |
| --- | --- | --- |
| `coverage.csv` | 対象日の開催予定に対するR。`date + jcd + race_no`。開催予定を取得できなければ予定不明とし、未開催扱いにしない | 開催予定の出典commit/blob/取得時刻、予定確定状態、snapshot数、予想/展示/結果の保存有無・状態・欠測理由。全対象母数を定義し、予想なしのRも架空snapshotなしに残す |
| `races.csv` | 保存予想snapshotごとのrace。`snapshot_id` は原本commit/blob/JSON位置で一意、`race_key=YYYYMMDD-JJ-R` は結合用 | date、jcd、race_no、原本区分、方式/世代、予想保存時刻、公式入力取得時刻、締切、result取得/確認時刻、公式URL、result_status、official_trifecta、payout_yen_per_100、欠測状態。存在しない予想snapshotや券を作らない |
| `tickets.csv` | 保存snapshotの券区分ごとの個別券。`snapshot_id + category + original_position` | 元順序、元の券文字列、正規券、券区分、オッズと出典/取得時刻、金額の定義、model/actual区分。同一券が別区分にある場合は原本を残し、母数・表示上の重複方針を明示 |
| `boats.csv` | snapshotに対応する艇/公式入力。`snapshot_id + boat_no + source_kind` | 艇番、実進入、avg_st、exhibition_st、marker、展示time、風/波/水温等、出典、保存/取得時刻、列別missing_reason。day/beforeの後刻値で予想snapshotを補充しない |
| `manifest.csv` | 出力batchと入力ファイルごと | contract_version、exporter/code SHA、exported_at_utc、対象期間、source_repo/ref/commit/path/blob、archive/source hashとbytes、各表の件数/重複/欠測/除外、CSVのSHA256、input_generated_at、latest_checked_at、population_id |

P0時点ではこれらは設計上のファイル名・列名で、ダウンロードできるCSVはなかった。後続の実mappingとfixtureは末尾のP1初回で範囲を示す。日時は元のtimezone付きISO文字列を保持し、UTC/JST表示を派生列へ分ける。`savedAt`、API `fetchedAt`、結果の `checkedAt`、集計 `generatedAt`、CSV `exported_at` を共通の「更新日時」1列へ潰さない。

`pending`（結果待ち）、`missing`（未取得/欠落）、`fetch_error`、`void`、`refund`、`review_required`、`not_scheduled`、`unknown_schedule` を分ける。元データに区別の根拠がない状態はunknownのまま保持する。払戻が未取得なら空欄＋missing_reasonとし、0を入れない。返還・不成立・同着等を既存ルールで確定できない行はreviewに置き、的中率/回収率の分母へ自動で足さない。

初回は既存ledgerと同じ母数を再現するview、未確定・除外のcoverage view、券区分別viewを分ける。券行の数をレース数として集計しない。`generationKey`、`population_id`、`selection_basis`、stake定義を固定し、同一点数比較以外を改善効果にしない。既存ledgerの `actualTicket` は公式結果の券であり実購入を示さないため、CSV案では `official_trifecta` と呼ぶ。モデルの `stakeYen/returnYen` も実購入の証拠ではない。実購入元が未接続なら実購入欄は未確認とし、個人売買・購入者・非公開会計CSVを公開Gitへ保存しない。

CSVはUTF-8 BOM、カンマ区切り、CRLF、標準的な二重引用符escapeを用いる。jcdの `01`、日付、raceKey、券 `1-2-3`、ID・hash・元の日時は文字列型。Excelの自動日付/数値変換を避ける。`= + - @` 等から始まる外部文字列はCSVの引用符だけでは式注入を防げないため、取込時文字列型の固定と安全な表示用escapeをfixture検証し、元文字列は別に照合できるよう残す。シート上限1,048,576行と原本約GB規模を踏まえ、期間分割・Power Query接続のみ/データモデル利用を検討し、巨大履歴の一括シート展開を既定にしない。

## Windows Excelの初回取込手順案

以下はP1でCSV生成・manifest検査が合格した後の手順。今のPCに実在するフォルダや接続ではない。

1. 既存Windows clone、空き容量、共有可能な作業パス、Excelの版とPower Query利用可否を確認する。本人採用の親フォルダ案 `Chappy-Boatrace-AI` 下の `01_元データ` / `02_Excel分析` 等は論理構成であり、既存フォルダ確認前に新規cloneや同期を強制しない。
2. `01_元データ` に検査済みの派生CSV一式だけを置き、Excelブックは `02_Excel分析` へ。原本clone、生成CSV、大きいExcel、非公開会計をGit管理対象と混ぜない。クラウドからの自動取得方式はまだ未接続であり、PC停止中のローカルファイル更新を保証しない。
3. Excelの「データ」→「テキストまたはCSVから」で各CSVを選び、文字コード65001 UTF-8・区切りカンマを確認。「データの変換」で自動型変更を外し、ID/日付/券/元日時を文字列、金額や秒を根拠のあるnullable数値へ設定する。空欄・nullを0へ一括置換しない。
4. `manifest.csv` を読み、入力SHA・対象日・各表件数・最新の入力生成時刻・欠測/除外・CSV hashを確認する。race表とticket/boat表はキーで結合し、結合前後のrace数が増殖していないか確認。監査用の不足表を残す。
5. 「すべて更新」で同じ固定batchを再取込し、件数・母数・原本SHA・払戻・既存ledgerの同条件viewと一致することを確認する。更新成功表示だけでは元CSVの鮮度を保証しない。ブック保存後に閉じて開き、文字列型・欠測・数式安全性を再確認する。

Windows初回設定・更新の本人操作が必要なら、検証済みCSVと実パスをそろえて1回分を案内する。Claude Code/ChatGPTへのログイン申告は、両者が同じWindowsパスを読める証拠ではない。今回のCloudワークスペースを本人のWindowsとみなさない。

## 実施済み検査と次の1件

- 固定refのコード・tree・size metadataと上記の小標本を読取り照合。全期間再計算、巨大日次JSON/gzip展開、原本の後付け補完は未実施。
- Node v24.22.1で既存fixture `node --test scripts/test-daily-health-check.cjs scripts/test-weekly-stats.cjs` を1回実行、19/19成功。これは既存判定関数の回帰確認で、実データの全列整合・Excel連携の検査ではない。
- `test-analysis-input-contract.js` は実データ全期間のreport照合を含むためWorkでは実行しない。大規模計算・研究結果は既存Actionsの保存成果を使う。
- P0時点では実装/CSV/Windows取込/PC停止中のローカル更新/独立バックアップ復元は未完了だった。後続CSV試作は末尾のP1初回へ。データ保持と公開可否は、取得経路・原本・private入力ごとに再確認が必要。

次の具体的な1件は、**公開原本の直近1日を固定し、archive/metaの検証→既存締切前契約→coverage/race/ticket/boatと欠測の派生CSVを一時領域へ生成する読み取り専用エクスポータとfixtureを検証すること**。最初に対象期間・出力量・世代・非公開除外を固定し、重複/欠測/返還・未確定/時刻逆転/CSV型変換を検査する。必要検査・独立レビュー・CI・最新head/main照合後に依頼済み範囲を反映し、Windows実機取込は別の実証として記録する。

## P1初回：1日限定のオフラインCSV試作

`scripts/export-excel-csv.cjs` は、上のP0入力契約から派生CSVを生成する最初の試作である。エクスポータ、fixture、既存 `check-analysis-winning-method-contract.yml` の検査追加だけを接続し、収集・公開・既存成績計算は呼び出さない。Windows Excelブック、PC上の共通フォルダ接続、Power Query実機更新、クラウドからの自動配布・定期更新は今回の対象外で未実証。

入力は公開正本 `takechanman12250711-oss/chappy-boatrace-ai` のローカルcloneと、別の読み取り専用フォルダに用意した固定commitのファイルコピー。実行する日の指定は必須で、複数日・`main`等のmutable ref・自動の全期間走査を受け付けない。ネットワーク・認証・GitHub書込み・API再取得を行わない。Gitのlazy fetchも無効にしており、必要なcommit/treeがローカルになければ取得を代行せず停止する。

```sh
node scripts/export-excel-csv.cjs --repository-root /path/to/chappy-clone --input-root /path/to/frozen-input --source-ref 3a87454dc2d214d781e00349b46279b1c19bf6ca --date 20261120 --output /path/to/new-batch
```

上記パスは説明用で、Windowsの実在パスや接続済み設定を示さない。cloneのoriginが対象repoであることを検査するが、origin文字列自体はGitHub配送の独立証明ではない。入力コピーを取得する担当が正規GitHubで固定refを照合し、次の5pathを同じrefから準備する。Git treeに存在するファイルのローカルコピー欠落は、正本の欠測として扱わずエラーにする。

- `data/predictions/source-archives/YYYYMMDD.json.gz`
- `data/predictions/source-archives/YYYYMMDD.meta.json`
- `data/results/YYYYMMDD.json`
- `data/site/days/YYYYMMDD.json`
- `data/site/before/YYYYMMDD.json`

archive/metaは必須。結果・day・beforeが固定Git tree自体に存在しない場合はmanifestに不存在を残し、結果欠測/予定不明等を保持する。入力コピーの各bytesを固定refのGit blobと照合し、既存archive helperの `validateMetadata` / `sha256` / `parsePredictionJson` と同じ規則を使う。既存reader本体は出力長上限を持たないため、試作内では `gunzipSync({maxOutputLength})` による1回の上限付き展開で、圧縮/展開bytes・両SHA256を照合する。metadataが虚偽でも複数gzip memberでも上限を超えた展開は停止する。P1初期prototype(PR #1509)の既定上限は展開256MiB、gzip32MiB、他JSON各8MiB、metadata16KiB、snapshot総数5,000、全表100,000行、出力合計64MiB、1cell64KiB。上限超過を理由に券・行・日付を間引いて成功へ変換しない。

出力はrepositoryと入力フォルダの**外**にある新規ディレクトリだけ。privateな一時ディレクトリ内で5CSV全部を作り、検査後にbatchとしてrenameする。既存出力を上書きする `force` や自動再試行はない。CSVはUTF-8 BOM/CRLF/引用符escapeで、外部文字列の式開始をapostropheで無害化する。券の元文字列hashと `csv_text_escaped` を保持し、元文字列の正本は入力JSON/固定blobへ戻る。元の艇番・券順序・区分をCSV用に再選定しない。

prototypeの表と母数は次のとおり。

| 表 | 実装した粒度・制約 |
| --- | --- |
| `coverage.csv` | 同日saved schedule/予想/結果/beforeのキー和集合。開催予定未取得を非開催にせず、予想なしRも残す。`snapshot_count` と適格snapshot数、canonical選択、欠測を分離する。24場×12Rを一律に生成しない |
| `races.csv` | primary/verification/shadowの保存snapshotを元位置付きで保持。primary/verificationのcanonicalは既存 `mergePredictionSources` の優先順を使い、その後 `preDeadlineReason` を適用。shadowはそのcanonical母数へ混ぜない。無効/他日キーはmanifestの件数・元位置へ隔離する |
| `tickets.csv` | 保存済みpractical/practicalSelection、main/cover/flow/manshu、ticketRanks、candidate24Tickets、ticketSheets、referenceの保存済みexpandedTicketsを元 `source_field` / category / role / positionで保持。aliasの重複を元データどおり残すため、券表全行数を中心券数や成績母数にしない。formation文字列・flowFormations・evaluatedScenarioCandidatesから新券を生成しない。未知形式を含む全券エクスポート完成とはしない |
| `boats.csv` | 当該snapshotの `preRaceConditions` だけを使用。後刻day/before値で補充しない。raw `source_position` を行識別へ使い、艇番の欠測・1〜6外・重複をdrop/0補完せず理由と診断件数へ残す。平均ST・展示ST・今節ST・F/L markerを分離し、null/bool/文字列を数値0へcoercionしない。風・波・水温の実測0と欠測も分離する |
| `manifest.csv` | 入力ref/各pathのblob・SHA256/時刻、exporterと使う8コードfileのhash/HEAD一致、他4CSVのhash/件数、欠測・除外・重複・未対応範囲を保存。自己hashは循環するためmanifestへ埋めず、CLIのJSON返却に5CSVすべてのhashを返す |

`result_status` は保存元の状態、`result_validation_status` はCSV側の出典・URLのhd/jcd/rno・timezone付き確認時刻・締切の追加照合結果を示す。pendingは古い券/払戻が残っていても空欄。finished/void双方で締切根拠がない、または確認時刻が締切前ならreviewにする。coverageはcanonicalの `deadlineAt` / `deadline` を優先し、存在しない場合だけ同日saved scheduleの締切を結果監査用に使う（予想snapshotは補充しない）。返還・同着・出典不足・重複もreviewで、欠測を外れ/0円へ直さない。不正なbefore場/Rキーは診断に残し、架空のcoverage行へ変換しない。

`legacy_ledger_basis_eligible` は1日対象に対する既存canonical/preDeadline/official結果/保存中心券1〜10枚の基準フラグ、`csv_analysis_eligible` はさらにCSVの出典照合を満たした別フラグ。追加gateを既存ledger定義に取り込まず、的中・金額・回収率の再計算や会計変更を行わない。これらのフラグだけで全成績照合済みとは扱わない。コードcommitは入力refと別で、exporterと使うhelper全bytesがHEAD内blobに一致するときだけ記録する。作業tree/依存差分があればcode commitは空欄で、実行file hashを記録する。

原本collectionのうち `predictions` / `verificationPredictions` / `shadowV2Predictions` は保存snapshotの列を写す。shadowはcanonical/legacy ledger/CSV適格母数から外し、研究計算・封印解除・本番採用は行わない。`runs` など他配列は `ignoredCollections` に除外件数を残す。run履歴の全時点や未知の券形式を含む全区分・全履歴の完全exportではない。

`node --test scripts/export-excel-csv.test.cjs` は合成fixtureだけで、Git固定blob、archive破損/虚偽meta/複数member上限、canonical優先と時刻逆転、pending/void/返還/重複/異なる公式URL、nullable、元券区分と参考券、CSV式/引用符、出力・原本保護、code/data ref分離を検査する。実データ1日での実行結果・対象head・入力blob・CSV件数/hash・独立監査は、[同じIssue #1503](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503) と該当PRの作業記録を正本にする。実装・fixture成功・保存原本による実行・Windows更新・既存クラウド接続をそれぞれ分けて判定する。

## P1接続：既存ActionsからCSVまたは停止診断を保存

`Build boat data site` の既存08:23/11:43 JST・既存push/手動起動に、独立した読み取り専用 `excel-csv` jobを接続する。新しいschedule/workflowは作らず、従来の収集job・公開・保存原本は変更しない。`github.sha` をcode/dataの固定入力として、必要な9コードfile（stream helper追加後）と対象日の5pathだけを取得する。`scripts/build-excel-csv-artifact.cjs` が**実行時に選んだJST前日の1日**を記録し、別日へfallbackせず、既存エクスポータを使う。遅延起動で選択日が変わる可能性があるため、予定cron時刻だけで対象日を判断せず `status.json` の `targetDate` / `selectedAtUtc` / `sourceRef` を確認する。

まず固定treeの5pathの存在とblobを調べ、metadataだけを取得・構造検査する。初期接続(PR #1510)では申告 `sourceBytes` が256MiB上限を超える場合に、gzipを取得・展開せず `status=blocked` / `reason=source_bytes_limit` / `csvGenerated=false` とする。metadataの申告hash/bytesと、実際に読取り照合済みのbytes/hashは分離し、未取得入力を検証済みにしない。欠測archiveや原本検査失敗も同様に停止し、上限緩和・間引き・前々日への差し替え・再収集は行わない。

成功時のartifactは5CSVと `status.json` / `SHA256SUMS` / `README.txt` だけ。statusには元exporterのcode/data SHA・各表hash・母数・診断に加え、wrapper自身の実bytes hash/blobとcode HEAD一致、取得済み入力、run ID/attempt、選択/完了時刻を保存する。別の原本stagingや`.git`、環境変数・認証値を含めず、生成物allowlistだけを90日保存する。失敗時も小さい停止診断3fileだけを保存するが、jobは終了コード1で失敗のままにする。**upload成功はCSV生成成功ではない**。`status=complete` / `csvGenerated=true` と5CSVのhashを確認してから取込対象にする。同日2回や手動起動のartifactは別の固定snapshotであり、母数を合算しない。

GitHubのActionsから該当runの `excel-csv-<run_id>-<attempt>` をダウンロードし、`SHA256SUMS` とmanifestを照合してから、検査済みCSVだけを既存Windows共通フォルダへ置く。90日artifactは長期原本バックアップではなく、PC停止中のGitHub生成とPC上ファイルの自動同期は別である。Windows実パス、Power Queryの実機更新、無人ダウンロード/配達は未接続・未確認。合成fixtureとPR CI、main反映、予定時刻の実データ出力を区別し、実run結果は同じIssue #1503へ記録する。

## P1大容量入力：全量展開/全ASTの同時保持をやめる

PR #1510の停止診断で、固定 `908405f9bdfe681cb725236263ef4005113ab06f` の20261121 archive metadataは復元302,837,291Bを申告し、従来の256MiB上限を超過していた。小さい直下JSONを同じ原本の代わりにせず、指定archiveの全bytes・圧縮/復元両hashを検査する。どのfieldがメモリの大半を占めるかは、サイズだけから断定しない。

`excel-csv-stream-source.cjs` はgzipを64KiB単位で読み、fatal UTF-8 decodeとJSON構文を**非出力のsubtreeも含め全走査**する。3対象collectionの各要素を最大16MiBだけnative JSON.parseし、従来CSVと既存race/canonical/締切前/世代helperが参照するfieldへ投影して保持する。全要素・不正要素の位置・重複・券alias・元票文字列/区分/順序・boats/ST/欠測・shadow除外は維持する。他のroot配列は従来どおりCSV非出力で、構文と件数を最後まで確認しignoredCollectionsへout-of-bandで渡す。巨大な穴あき配列は作らない。root重複keyはlast-wins、record内部はnative JSON.parseを使い、unknown fieldを黙って別の券や原本へ差し替えない。

単に256MiBの数字を外す変更ではない。新しい復元総量hard capは1GiBで、gzip32MiB・1record16MiB・保持投影/child stdout各64MiB・root date値16KiB・root key64KiB・数値token1024文字・深さ128・全snapshot5,000・既存の全表100,000行/出力64MiB/cell64KiBを独立に検査する。公開APIでの検査用lower overrideは認めるが、上限超過/Infinity/NaN/undefined/0/負数/小数/文字列等による無効化は拒否する。root documentはobjectを必須とし、従来の偶発的なscalar/array受入を空集合成功へ引き継がない。strict UTF-8・深さ等の新制約に違反した原本は理由付き停止となる。

同期export APIからは、heap512MiB・180秒・stdout64MiBのprivate childでstream処理し、全圧縮/復元fingerprint・構文・resource検査の完了後だけ親へ投影を返す。private IPCはnode:v8 binaryで、JSON再serializeによるInfinity→nullや-0の消失を防ぐ。childの失敗/timeout/上限/partial出力からCSVを公開せず、allowlist理由コードだけを停止診断へ渡す。入力原本やprivate IPCはartifactへ入れない。manifestに追加のhelper code provenanceとstream-resource監査行を記録するが、既存4データCSVの列・順序・母数・会計定義は変えない。

既存 `Check analysis winning method contract` のPR検査に、固定ref/20261121だけを扱う読み取り専用代表jobを追加する。新workflow/cronは作らず、main pushではこの代表jobを重複実行しない。PRコードと入力refを分け、全入力blob/圧縮bytes/hash前後不変、各選択recordについて原record対投影の既存createTables結果等価、親/子RSS各768MiB以下・全工程180秒以内、出力hashと原本無変更を検査する。Workでは合成fixtureだけを使い、303MB原本は既存Actions側で1回検査する。代表jobの結果・run/artifact・実測メモリは同じIssue/PRの作業記録を正本とし、実行前からCSV生成成功・定時配布・Windows更新成功とは報告しない。

## P1受取：外部SHAで固定した1batchとPower Query初回入口

作業ID `staff-20261121T180333Z-excel-receive`。前工程の[PR #1511](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/pull/1511)と[Issue #1503の引継ぎ](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7066192858)を継ぎ、CSVの再計算ではなく、検査済み成果物の受取と型を保持する初回取込入口を用意する。入力mainは `911aca29721233e686ef36f6482dec04cd45dc88`（2026-11-21T17:58:13Z）。この節のファイルは実装であり、PR/main反映状態・実runは同じIssue/PRの記録で確認する。

今回の正規接続確認では、Remote Desktop Commanderの接続端末は0件、既存Excelセッションも0件だった。Windows実パス、空き容量、Node、Excel版・Power Query、実機の初回更新は未確認。新しい接続・常駐agent・認証・タスクスケジューラ・有料サービスを作らず、本人に初期操作を依頼する段階には進めていない。

```mermaid
flowchart LR
    A[同じ固定runの公式Jobログのstatus SHA] --> C[offline受取CLI]
    B[同runの展開済8file] --> C
    C -->|全検査成功| D[専用root内の固定batch]
    D --> E[managed current.jsonをatomic切替]
    E --> F[Rootと期待SHAを固定したPower Query入口]
    F --> G[5表と出典・件数のreceipt表]
```

### 受取元と信頼する値

`scripts/receive-excel-csv.cjs` はNode 20以上の標準ライブラリだけで動く独立CLI。Git cloneやexporter依存ファイル、ネットワーク、ZIP parserは使わない。実WindowsにNodeがあることは未確認で、勝手に導入しない。実行ファイル自体はレビュー・main反映済みの**固定commit**から取得する。Windows共通管理フォルダの論理区分を維持し、たとえばコードは `04_AI社員`、受取rootは `02_Excel分析` 内の新しい専用子フォルダに置く。これは実在PCの絶対パスや接続設定ではない。

受取前に担当者が正規GitHub上で同じrun/attempt・headとJob成功を確認し、通常workflow `Build boat data site` の `excel-csv` job、step id `excel`（表示名 `Export previous JST day from the fixed public snapshot`）のJSON stdoutから `statusSha256` を取得する。producerは完成した `status.json` の実bytes SHA256をstdoutへ出す。代表検査jobでは検証JSONにも同じanchorを保存する。受取対象の日付、入力 `sourceRef`、実行コードcommit、run ID/attemptも正規runと照合する。**ダウンロードしたstatus自身や同梱SHA256SUMSから期待SHAを作って代用しない**。既存の古いrunに外部anchorがない場合は、このCLI用の検査条件が不足している。upload成功、artifact名や最新という表示だけで成功・鮮度を判断しない。

通常producerの同じrunのartifactを既存経路で取得し、OSの既存機能で新しい一時フォルダへ展開する。入力は `boats.csv` / `coverage.csv` / `manifest.csv` / `races.csv` / `tickets.csv` / `status.json` / `SHA256SUMS` / `README.txt` の8fileだけ。代表PR artifactは検証JSONを加えた9fileなので、その原本を保持したまま別フォルダに上記8fileだけを準備する必要があり、そのまま渡せば追加fileとして停止する。他runとの混在、停止診断だけのartifact、追加file、欠落fileは受理しない。ZIP取得・展開・自動配送そのものはこのCLIの機能に含まれず、今回Windowsで実行していない。

次は確認済みの実パス・値へ置き換えるPowerShellの書式例。placeholderを成功したrunや実在パスと扱わない。rootの親は既存ディレクトリ、root自体は初回は未作成の専用場所を指定する。

```powershell
node '<固定commitから取得したreceive-excel-csv.cjs>' `
  --input-dir '<同runの展開済8fileフォルダ>' `
  --root '<既存02_Excel分析フォルダ内の新しい受取専用root>' `
  --status-sha256 '<正規Jobログで確認した64桁SHA256>' `
  --source-ref '<そのrunの入力40桁SHA>' `
  --code-ref '<そのrunで検査したコード40桁SHA>' `
  --date '<そのrunのtargetDate:YYYYMMDD>' `
  --run-id '<正規run ID>' --run-attempt '<正規attempt>'
```

CLIは外部status SHAを最初に検査し、complete/CSV生成済み・固定repo/ref/date/run・committed wrapper/exporter・入力検査申告・exact5CSVの実hash/bytes・既存header順・quoted CSV/BOM/CRLF・全行数・型・式文字列guard・manifest出典を照合する。数値の負のST、小数の不正艇番やcourseを丸めず保持し、元券の安全化apostropheは削除しない。入力原本を再取得・再照合する機能ではなく、外部anchorへ束縛されたproducerの検査結果を受け取る。元予想や結果の再生成・再精算・新しい成績判定は行わない。

成功後の配置は `.chappy-excel-root.json`、`batches/<statusSHA>/` 内の元8fileと `receipt.json`、および `current.json`。検査した同一Bufferをそのまま保存し、入力pathからの再copyやCSV書換えはしない。batch IDはstatus SHA全64桁。同日別runも別snapshotとして保持し、合算しない。`current` は**最後に明示的に受理したbatch**であり、最新日や全結果確定の保証ではない。producer選択・生成・完了時刻、原本更新時刻、receiver受取時刻は別々に記録する。

既存rootは正しい管理markerと許可されたエントリがある場合だけ受理し、一般のユーザーフォルダやCSVを上書きしない。input/rootの親子重複、Git checkout内、symlink/junctionとhardlink入力を拒否する。専用lockで並行receiverを停止し、元の `current.json` をunlinkせずrenameで切り替える。初期と最終のmanaged marker/pointerを再照合し、途中変更なら停止する。ただしこれは敵対する別プロセスや停電を完全排除するOSの改ざん防止・永続性保証ではない。権限はWindowsで実検証していない。

同一batchを再度指定してもファイルや受取時刻を作り直さず、既にcurrentなら `already_current`。Windows側file lock等でpointer切替が失敗した場合も旧pointerを保持し、完成済batchは削除しない。原因解消後の同じ明示入力は固定batchを再検査して使う。途中停止の `.receive.lock` は勝手に解除せず、担当・実行終了を確認して原因を記録する。`--force`、自動再試行、別日fallbackはない。

### Power Queryの初回入口と確認

実機のExcel版・Power Query利用可・受取rootの読み取り・Nodeでの受取成功を担当者が確認できた後にだけ、[`docs/excel/ChappyBatch.pq`](excel/ChappyBatch.pq) を空のクエリの詳細エディターへ入れ、クエリ名を `ChappyBatch` とする。先頭の `Root` と `ExpectedStatusSha256` を、実rootと同じ正規JobログのSHAに設定する。これはまだ実機で行っていない手順である。Power Queryのプライバシー/資格情報を勝手に変更・緩和せず、ローカルfile読み取りが既存設定で許可されなければ不足条件として停止する。

`ChappyBatch` は5tableとreceipt tableのrecordを返す。各表を読み込む空クエリは `= ChappyBatch[coverage]`、`= ChappyBatch[races]`、`= ChappyBatch[tickets]`、`= ChappyBatch[boats]`、`= ChappyBatch[manifest]`、`= ChappyBatch[receipt]`。自動追加の「変更された型」stepを使わず、この入口の型指定を維持する。date、場コード `01`、race key、ID、艇番raw、元券・normalized券、hash、世代、ISO時刻はtext。空欄はnull、実測0は0。index/count/race_noだけ整数、払戻・boat_no・course・ST等はnullable number、boolはtrue/falseだけで0/1へcoercionしない。券alias、参考、shadow、canonicalを合算しない。

Excelは複数参照クエリのキャッシュ共有を保証しないため、各評価が同じ明示SHAのbatchだけを読む。評価中にcurrentが変われば不一致で停止し、別batchへ自動追随しない。**次batchは外部検査後にExpectedStatusSha256を明示更新する操作が現時点では必要**。日々の自動配達・信頼anchor引継ぎ・無人refreshは未接続の残件で、今回の手動初回入口をその完成と説明しない。

一部のrefreshが失敗すると、Excelの既存tableやcacheに旧batchの値が残る場合がある。6tableすべての更新完了とreceiptの固定batch照合が揃うまで、ブック全体の更新成功や表同士の比較を確定しない。

MはUTF-8 CSVを1batchから読み、header順・row数・実bytes長・status/receipt/pointerの出典を照合する。標準Power Queryに存在しないSHA256 APIを追加せず、Mのrefresh時に内容hashを再計算しない。receiver検査後の同サイズのローカル改変を検出する暗号保証はない。batchを手編集せず、改変の疑いがあれば受取CLIの再検査を通す。

初回refresh後、receipt表のbatch/status SHA・入力/コードSHA・対象日/run/attempt・原本source SHA・5表のrowsと時刻を正規runの保存結果と照合する。manifestのinput blobと原本時刻・欠測診断も見る。Power Query previewだけの表示行数やrefresh日時を原本の件数・鮮度に置き換えない。欠測やpending/voidを外れ・0円へ変換せず、`model-input-not-actual-purchase` は実購入損益ではない。今回、実購入・精算の追加確認や変更は行っていない。

合成fixtureではproducer→受取CLIの実行、standalone配布、固定hash・型・改変拒否・既存file保護・排他・pointer途中変更をLinuxで検査する。Mは既存schema/type対応の静的検査と独立parserの構文検査であり、Excel builtinの利用可・実機評価・Windows rename/file lock成功を証明しない。既存代表PR jobは既に生成した同じ5CSVをreceiverへ渡し、原本の2回目の展開をせずhash/bytes不変とrun/pointerを照合する。次は、既存の実機接続が使える時にWindows版/実root/Node/Power Queryを確認し、この固定batchで6table初回refreshの件数・原本SHAを照合する1件を引き継ぐ。

## P2保存研究台帳：既存phase7/8を再計算せずCSVへ投影

作業ID `staff-20261121T200352Z-excel-saved-ledger`。本人の[既存改善案検証・週次レポートExcel統合の依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)から、まず保存済み研究状態を一覧へ移す。入力mainは `fcb98b1bf6a352a2e7097ffe31758b0f0c62d091`（2026-11-21T18:57:37Z）。前回のCSV生成・受取・Power Query入口を作り直さず、次の公開済み小JSONだけを読む。

| 保存入力 | 読取refのblob | bytes | 時刻の意味 |
| --- | --- | ---: | --- |
| `data/stats/theory-validation-phase7-lifecycle.json` | `23f86d63279facf6f0da056cf2d28e515c6dac8c` | 12738 | `sourceGeneratedAt` は入力phase6の生成時刻。phase7自身の生成時刻ではない |
| `data/stats/theory-validation-phase8-cycle.json` | `8a37f9450c230b0e26c0f558b4eac3e8dab190cb` | 27516 | `generatedAt` と `sourceCoverageGeneratedAt` は別。最終収集時刻や全入力の鮮度へ読み替えない |

`scripts/export-excel-research-ledger.cjs` はNode 20以上と既存Git checkoutで動くoffline CLI。保存レポートのgenerator、予想/結果原本、gzip、sourceEvidenceに列挙された別fileを読んだり実行したりしない。研究の再評価・採否判断・新候補・公開・購入・精算は行わない。既存collector/cron/配達/Windows設定を変更しない。

```mermaid
flowchart LR
    A[固定refの保存phase7とphase8] --> B[blob・型・ID・共有状態を検査]
    B --> C[既存値と元row JSONをCSV投影]
    C --> D[別の新規専用出力dirを排他確保]
    D --> E[CSVとchecksum保存・statusを最後に確定]
    E --> F[検査後にExcelへ別取込・実機未確認]
```

実行書式は次のとおり。`--source-ref` は入力を読み取る固定40桁commitであり、保存レポートを生成したcode commitの証明ではない。`--input-root` 配下には上の2pathの実bytesが必要で、指定refのGit blobと完全一致しなければ停止する。Gitのoriginも指定の公開repoに限定し、実行中のexporter/CSV formatterと依存codeはcheckout HEADのblobへ照合する。外部GitHubにそのrefが存在することの独立確認は担当者が同じIssue/PRで行う。

```powershell
node scripts/export-excel-research-ledger.cjs `
  --repository-root '<既存Git checkoutの実root>' `
  --input-root '<固定refの2保存JSONを同じ相対pathで置いた実root>' `
  --source-ref '<確認済み入力40桁SHA>' `
  --output '<Gitと入力領域の外にある新しい専用dir>'
```

実CLIの生成時刻は実clockだけを使い、日時を指定する公開optionはない。module testだけの時刻注入はstatusの `exportClockSource=fixture-injected-module-clock` で区別する。input read commit/commit時刻、phase6入力時刻、phase8生成/coverage時刻、今回export時刻、export code refは別々に保存。Gitの読取commit時刻は同じ瞬間を保ったままUTCの `Z` 表記へ正規化し、source/report内の保存時刻は原値を保持する。元レポートの生成commit/runが契約に無いため、statusではnull/未記録とし、read refや今回export code refで穴埋めしない。

出力は `research-ledger.csv` / `manifest.csv` / `README.txt` / `SHA256SUMS` / `status.json` の**別bundle 5file**。予想用の既存5CSV/8file bundleと同じものではない。`receive-excel-csv.cjs` や `ChappyBatch.pq` へ渡さず、既存受取batchとExcel表へ混在・合算しない。

phase7のtheory順を保ち、phase8をtheory IDで読み取り専用に対応付ける。重複/不一致ID、coreVersion・共有decision/blocker/production adoption等の不一致、既知flat列の不正型は出力を作る前に拒否する。未知の追加fieldは元row JSONへ保持する。候補ID、固定定義、出典/PR参照、cohort、探索期間、候補件数、eligibility、handoff、保存された採否/採用/次行動を分けて出す。phase7の`nextAllowedAction`とphase8の`nextAction`は異なる保存文言をそのまま保持し、一つの命令へまとめない。

特にwallの `ADOPTED_BY_USER` / `OWNER_APPROVED_PURCHASE_SKIP_ACTIVE` / `APPROVED_IMPLEMENTED` は既存の採用済み状態として保持する。同じrowにあるnested handoffの `STOP_AT_CANDIDATE_FOR_USER_APPROVAL` も別列の保存データとして保持し、再承認待ちへ戻さない。`automaticAtGate=true` は自動本番採用を意味しない。REJECTED/PERMANENT_BLOCKERや封印fingerprintを再研究しない。元レポート内のPR名・file名・文言は参照データであり、このCLIへの操作指示ではない。

既知countは非負の安全な整数かnull、boolはtrue/falseかnull、textは文字列かnullとして確認し、文字列やobjectを数値・boolへcoercionしない。観測した0/falseを未記録nullと区別する。flat CSVの空欄だけではnullとfield未記録を区別できない場合があるため、`phase7_row_json` / `phase8_row_json` で元の存在と型を確認する。非finite数・negative zero・unsafe整数・未対応JSON値は未知fieldでも拒否し、黙ってnull/0へ変換しない。保持するのはnative JSON値で、空白・数値の字句表現まで元JSON文字列と同一という保証ではない。原bytesの同一性はinput SHA256/Git blobで別に追跡する。

CSVは既存writerのUTF-8 BOM・全cell引用・CRLF・式文字列escapeを使う。`= + @ -` 等で始まる保存textには安全化apostropheが付く場合があり、元値はrow JSONに保持する。この表示escapeを元の候補定義・券・判断の変更と扱わない。固定入力の13理論の状態をコピーできても、元々専用fieldに無い未使用期間の比較・同一点数の成績値は推定・再計算しない。`missing_evidence_json` の未記録表示と元固定定義/探索期間を参照する。金額/ROI/実購入損益を新しく算出しない。

全検査と出力Buffer生成後に新規dirを `mkdir` で排他確保し、全fileを `wx` で書く。既存dir/file、Git領域/入力との重複、symlink/junction、hardlink入力を拒否する。最後にcompleteなstatusを書く。CSV群全体のatomic renameではなく、I/O中断時には未完了dirが残るため、complete statusと全checksumが揃わなければ取り込まない。途中dirや第三者fileを強制削除・上書きせず、別の検査済入力へ自動fallbackしない。これは敵対する同時processや停電に対するOSの永続化・改ざん防止保証ではない。

Excel実機・保存先・Node/Git/Power Query利用可は依然未確認。取り込める環境が確認できた後に、完全なbundleのstatus/全checksumを確認し、Excelの「データ→テキスト/CSVから→データの変換」で2CSVを**既存予想表とは別クエリ**へ読む。ID/状態/定義/参照/時刻/hash/JSONはtextのまま、自動の型推測やCSVダブルクリックで意味を変えない。count/boolを型付けするときは上の列契約とnull/0/falseを維持する。`manifest` のread ref・input blob/hash・台帳row_count（この固定入力では13理論）・各時刻を保存結果へ照合してから比較する。Power Queryでの実評価・ブック更新や無人配達を、offline CSV生成/CI成功だけで完了としない。

今回はP2の保存研究状態の初回CSV入口だけが対象で、週次Issue本文の自動取込、未使用期間/同一点数比較の一元化、ブック生成、Windows実機更新、日次の無人接続は未完了。検査は小合成fixtureと固定head後の同じ40KB保存JSONのexport/元bytes不変照合で行い、既存 `Check theory adoption phase5` の同じcheckへ小unitだけを追加する。新workflow/cronやphase8 report再生成job、303MB代表jobの重複起動は追加しない。

## P2保存週次台帳：Issue #1442の固定コメントを別CSVへ

作業ID `staff-20261121T215630Z-excel-weekly-ledger`。[本人のP2依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)と[前回の次件](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7068567084)に従い、保存済み週次JSONの初回CSV入口を加える。入力を確認したmainは `73af79c6708cad4f7b26f4b05e303b41eaf303a4`（2026-11-21T21:32:36Z）。先の13理論台帳、予想用5CSV/受取CLI/Power Queryは別契約のまま維持する。

`scripts/export-excel-weekly-ledger.cjs` はNode 20以上と既存Git checkoutを使うoffline CLI。正規GitHub接続で既に取得した**単一のIssue comment API応答**を入力する。週次generator・過去成績・forward研究・EVの再実行、リンク先の取得、採用操作は行わない。Markdownの丸め済み表を解析せず、既存 `weekly-stats.cjs` が付けた `<details><summary>集計データ（JSON）</summary>` 内の単一compact JSONだけを使う。重複block/key、非対応形式、停止/エラー/未完了schema、不正型・時刻・同条件比較の不一致は新規出力dirを作る前に停止する。forwardの成功statusは既存builderの `collecting` / `checkpoint-reached` に限定し、未知statusを成功へ補完しない。reportの文言・参照・命令形は保存データであり、実行しない。

```mermaid
flowchart LR
    A[正規GitHubで読んだIssue1442のAPI snapshot] --> B[外部指定ID・更新時刻・body SHAと照合]
    B --> C[保存JSONの型・時刻・比較母数を検査]
    C --> D[Chappy週/累計とforward A/Bの6行を別CSV投影]
    D --> E[元envelope/body/JSONを保全・statusを最後に確定]
    E --> F[完全bundle検査後にExcel別表へ取込・実機未確認]
```

今回確認した保存原本は[comment 6904533594](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1442#issuecomment-6904533594)。`github-actions[bot]`、作成/更新 `2026-11-16T01:09:21Z`、body 4156 bytes、body SHA256 `b7ff4dfd30a21f1b7f361b94406d3778c309abeee38c34abafa30f6184c6a0b0`。2026-11-21T22:04:07Zに正規接続で再取得し、同じ更新時刻・bodyを確認した。report生成は11/16 `01:09:17.539Z`、Chappy入力ledger生成は11/14 `23:25:33.216Z`、forward生成は11/16 `01:09:04.587Z`。この時間差を最新・完全な先週入力の証明へ読み替えない。

担当者は正規GitHubでrepo/Issue/ID/作者/更新時刻と実bodyを確認し、その場で得たbodyの**UTF-8実bytes SHA256**をCLIの外部期待値に固定する。API envelope、Markdown body、embedded JSONは別々のhashを持つ。入力file自身の再hashを、独立した取得・照合の代用にしない。CLIのURL/作者字段とhashの一致だけではGitHub認証・正規投稿・モデル実行の独立証明にならない。

```powershell
node scripts/export-excel-weekly-ledger.cjs `
  --repository-root '<固定code HEADの既存Git checkout>' `
  --read-ref '<資料を確認したmainの40桁SHA>' `
  --source-comment '<正規接続で取得した単一comment API JSONの実path>' `
  --comment-id '6904533594' `
  --comment-updated-at '2026-11-16T01:09:21Z' `
  --expected-body-sha256 'b7ff4dfd30a21f1b7f361b94406d3778c309abeee38c34abafa30f6184c6a0b0' `
  --retrieved-at '2026-11-21T22:04:07Z' `
  --output '<Git・入力fileと重複しない新規専用dir>'
```

これは上の**同じ取得snapshot**の書式例であり、次のコメントへIDやhashだけを流用しない。再取得した場合はその取得時刻・更新時刻・bodyの期待値を一緒に固定する。CLIは取得しておらず、`retrieved-at`は担当者が記録した取得完了観測時刻。実export時刻はsystem clock、fixture注入はmodule testだけに限りstatusで区別する。read commit時刻と取得/export時刻はUTC `Z`、保存report内のISO時刻は元のtimezone表記を保持する。`read_ref`と実行code HEADはreport生成commit/runではなく、今回のcodeと資料の参照である。生成commit/runは週次JSONの契約に記録されていないためnullのまま出す。別途の正規Actionsログ照合はIssue/PRの証拠として分け、artifact内部と同一と推定しない。

CSVの列は [`HEADERS`](../scripts/export-excel-weekly-ledger.cjs) が正本。6行はChappy `week` / `cumulative` と、保存 `holdPickupForward.summary` の `main` / `formation` × `baseline` / `data`。他サービスの `boatraceEv`、placement/variety等の非展開項目は元JSONに保持するだけで集計・比較し直さない。

| 列群 | 値・単位・欠測の扱い |
| --- | --- |
| source / 時刻 / hash / `row_id` | 固定commentと資料read ref、生成・入力・更新・取得・export時刻を分離。`freshness_status=saved-snapshot-not-live` |
| `period_*` | Chappy週のfrom/toとforward独自のfrom/toを別に保持。累計の開始日は未記録なのでnull。builderの `00000000` sentinelを実日付として出さない |
| `races` / `hits` / `tickets` | 保存済み非負整数。Chappy ticket数は保存されていないためnull、金額÷100で補作しない |
| `model_stake_yen` / `model_return_yen` / `saved_model_profit_yen` | 保存モデルの円。Chappyのstake/return/profit、forwardのcost/returnedをそのまま投影。未記録profitはnull、差引計算しない。`accounting_basis=model-simulation-not-actual-purchase` |
| `saved_hit_rate_pct` / `saved_roi_pct` | 保存された百分率。nullと0を分け、分母から再計算・丸め直しをしない |
| `comparison_*` | 同じraces/tickets/costの保存A/Bに限る。ROI差と95%区間は**percentage points**、JSONの `{low,high}` を保持。各armで同じ比較値が繰り返されるので合計しない |
| pending/refund / candidate / generation / adoption | 週次契約に無いpending件数・返還額・候補ID・生成commit/runはnull。過去checkpointを現在の採用状態や13理論の候補へ結び付けない |
| `saved_row_json` / `missing_evidence_json` | 未知の追加field、明示null・0・falseと元fieldの存在を保持。未確認を0や成功へ補完しない |

出力は `source-comment.json` / `source-comment.md` / `saved-report.json` / `weekly-ledger.csv` / `manifest.csv` / `README.txt` / `SHA256SUMS` / `status.json` の**専用8file**。envelope/bodyの実bytesは入力と同一、`saved-report.json` はnative JSON値を保持する整形copy。CSVは既存writerのBOM/全cell引用/CRLF/式文字列guardを使う。`manifest.csv`には元snapshot・出力CSVと10個の実行依存codeのhash/bytes/blobを記録する。source上限1MiB、bundle上限8MiB。Gitの公開origin、固定read commit、実行中codeとHEADの全依存blobを照合する。

出力dirはGit外の未作成専用場所を排他確保し、元file・既存dir/fileを上書きしない。link/junction・hardlink入力、入力/Git領域との重複を拒否する。全bytes検査後に `wx` で保存し、complete statusを最後に書く。中断時の部分dirは未完成として保持し、強制削除・再送やfallbackは行わない。これは敵対processや停電への永続性・改ざん防止保証ではない。

完全なstatusと全checksumを担当者が照合できた場合だけ、`weekly-ledger.csv` と `manifest.csv` をExcelの「データ→テキスト/CSVから→データの変換」で**別クエリ**へ取り込む。ID/期間/hash/ISO時刻/JSONはtext、数値は上表のnullable型を明示し、空欄を0や外れへ変えない。既存 `receive-excel-csv.cjs` / `ChappyBatch.pq`、予想用8file、13理論の5fileへ混在させない。Windows・Excel実refresh・無人配送は未確認。今回の範囲は保存snapshotの初回offline入口までで、既存週次Actions/収集/定期設定は変更しない。

## P2週次専用の受取とPower Query入口

作業ID `staff-20261121T230102Z-excel-weekly-query`。[本人P2依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)と[前回の次件](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7069913335)に従い、既存週次8fileを別クエリへ渡す。開始mainは `5c5d20aec6a6d222406cf7dcf2cfebfc0f2ddba9`（2026-11-21T22:37:16Z）。週次generator/exporter、旧予想receiver/`ChappyBatch.pq`は変更せず、完成済みCSVを再生成しない。

`scripts/receive-excel-weekly-ledger.cjs` はNode20以上・標準libraryで展開済み8fileを検査するoffline CLI。入力file自身の再hashだけを独立したpinへ置き換えず、正規取得/生成記録の `status SHA256`、read ref、producer code ref、comment ID/更新時刻/body SHA256を外部期待値として全て指定する。wrong family・余分/欠損file・上限超過・不正UTF8/JSON・hash/元snapshot/保存投影/manifestの不一致は出力前に停止する。既存の保存値を投影してCSV bytesと照合するだけで、成績・ROI・CIの再計算やリンク取得は行わない。外部pin・作者字段の整合だけでは正規GitHub認証や元モデル実行の証明にはならない。

```powershell
node scripts/receive-excel-weekly-ledger.cjs `
  --repository-root '<固定receiver code HEADの既存checkout>' `
  --input-dir '<検査対象の週次専用8file dir>' `
  --output '<Git/元dir/旧receiver rootと重複しない未作成専用dir>' `
  --status-sha256 '3885770cdcb9945fb67de8d98c5cf43161174bd37b51b84cde8bbb7ff38c3c5d' `
  --read-ref '73af79c6708cad4f7b26f4b05e303b41eaf303a4' `
  --code-ref 'd0ecd73c2636ec0287e174aa4031abf76d09d910' `
  --comment-id '6904533594' `
  --comment-updated-at '2026-11-16T01:09:21Z' `
  --body-sha256 'b7ff4dfd30a21f1b7f361b94406d3778c309abeee38c34abafa30f6184c6a0b0'
```

上記は前回の同じ保存bundleにだけ対応する実pin例。別snapshotへ流用しない。source8file/7checksum/complete statusの6file記述、元envelope/body/JSON、6行×46列とmanifest14行（入力4/code10）を照合する。実行receiver/M/投影依存12fileも固定HEADのblobと照合する。元8fileの全bytesを未作成dirへ `wx` でcopyし、検証receiptを最後に保存する。既存fileを上書きせず、symlink/junction/hardlink、Git領域・元dirとの重複・旧予想受取root配下を拒否する。途中失敗dirは未完成として保持し、force/fallback・current pointer切替・予約解除はない。元bundle上限8MiB、受取receiptはこの上限に含まれない小さい派生metadataである。

新dirの `receipt.json` は `chappy-weekly-receipt-v1`。元status/body/ref/各filehash、producer/source/受取時刻、6/14行、receiver code/M依存を持つ。受取時刻はsystem clockのUTC `Z`、module fixture注入は区別する。受取/Excel refresh時刻でreport/ledger/forwardの鮮度を更新しない。receiptの `complete` はoffline検査とcopy完了であり、実Excel・無人配送・実購入精算を意味しない。

[`docs/excel/ChappyWeekly.pq`](excel/ChappyWeekly.pq) を、既存予想・13研究台帳とは別の空クエリ `ChappyWeekly` に貼る。`Root` は上の**検査済み専用dir**、`ExpectedStatusSha256` は同じ外部期待値にだけ差し替える。確認できていないWindows保存先やExcel版を決め打ちしない。返却recordの `weekly` / `manifest` / `receipt` と、後述の `forwardMetadata` を参照する別クエリ（例 `= ChappyWeekly[weekly]`）から表へ読み、二重にappend/集計しない。

Mはreceipt/statusのversion・外部期待SHA・snapshot/ref/時刻/宣言hash・実bytes長・列順/件数を照合する。**M内でSHA256を再計算しない**。受取後に同じサイズでローカルfileを変更した場合など、暗号学的再検査はMの保証外なので、refresh前に元8fileを再検査して新しい専用dirへ受け取る。元/旧dirは保持し、同じ完成dirを上書きして再検査済みとしない。receipt fieldの自己申告だけを新しい信頼根拠へ昇格しない。

週次46列のうち8列（races/hits/tickets/モデル金額/pending/refund）をnullable safe整数、5列（保存的中率/ROI/差/区間）をnullable number、残り33列はtextとする。`source_issue`/comment ID・期間キー/ISO時刻/hash/JSONは識別子としてtextのまま。manifest12列はbytes/row_countだけnullable整数。空欄nullと観測0・負の保存損益を区別し、75.9を0.759へ変換しない。ROI差と区間はpp、A/B各armに同じ比較値・母数が繰り返されるため合算しない。Chappy週と累計にも対象期間の重複があり、forwardは別会計なので、6行全体の賭け金・払戻・ROIを単純合算しない。JSON内false/0/nullや旧checkpointを現在採用・実購入へ読み替えない。

検査は小合成fixture、既存実bundleの全bytes保持、独立parser/固定head監査、既存軽量Phase5 unitで行う。Microsoft `powerquery-parser` の構文検査とWindows ExcelでのM評価/ブックrefreshは別の検査であり、構文成功だけで組込関数・型・実更新が実証されたとはしない。新workflow/cron/有料service/大規模Work計算・Windows常駐agent・公開/認証/原本変更は追加しない。

## P2保存研究13理論：専用受取とPower Query入口

作業ID `staff-20261122T000354Z-excel-research-query`。[本人P2依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)と[前勤務の次件](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7070643786)に従い、完成済みの保存研究5fileを別表へ接続する。開始mainは `aff34675659ba692f37a2beeb8ed92a3aa80ae60`（2026-11-22T00:03:43Z）。旧予想・週次のreceiver/M、研究exporter、研究・収集workflowは変更しない。

```mermaid
flowchart LR
    A[正規生成記録の外部status SHAとread/code ref] --> B[既存研究5fileのhash・schema・保存値整合検査]
    B --> C[未作成専用dirへ元5fileをexact copy]
    C --> D[固定HEADのreceiver/M依存を記したreceiptを最後に保存]
    D --> E[別クエリChappyResearchの研究・manifest・receipt表]
    E --> F[Windows Excel実refreshは別途未確認]
```

`scripts/receive-excel-research-ledger.cjs` はNode20以上・Gitの既存checkoutを使うoffline CLI。本人依頼の保存bundleと、正規生成・検査記録で固定した**外部のstatus SHA256 / read ref / producer code ref**を全て指定する。入力自身の再hashを独立根拠へ置き換えない。5fileのexact集合・8MiB上限・regular single-link file・UTF8/JSON・2CSVのstatus記述・4checksum・manifest12行（output1/input2/code9）・IDと共有状態・nullable型を出力前に照合する。wrong family・未完成・余分/欠損file・不一致は停止し、旧予想や週次bundleへfallbackしない。

```powershell
node scripts/receive-excel-research-ledger.cjs `
  --repository-root '<固定receiver code HEADの既存checkout>' `
  --input-dir '<完成済み研究専用5file dir>' `
  --output '<Git/元dir/旧予想・週次rootと重複しない未作成専用dir>' `
  --status-sha256 'ae45b85c82ea4a2fef394a7bc9fd260a2d594af6d115b5524ea239b27d7cee0b' `
  --read-ref 'fcb98b1bf6a352a2e7097ffe31758b0f0c62d091' `
  --code-ref '2b229360de4ae48403a38ca740169cd438e42861'
```

これは前勤務で検査した同じ保存bundle（2026-11-21T20:28:56.900Z export、62894 bytes）のpin例。`research-ledger.csv` は48241 bytes・13行、SHA256 `2775bb7bd740b1f57887e38cdd80c8a5913bb21fc6e2f5e9b3a9d329a07bf33e`。`manifest.csv` は9334 bytes・12行、SHA256 `1f986f25256b9f30fcdcb5fc0616c293ad39a977e49b00063f964b58e59c78de`。別snapshotへ流用しない。statusの暗号学的pinは2CSVと保存出典/code記述を結び付ける。statusに直接含まれないREADMEは、公開済みv1 producerの固定本文740 bytes・SHA256 `74f4c98a3a7f4691f1dd8d235de42f527ae852872ab9a227bd1b6cfb1f4c1227`も検査するため、READMEとchecksumだけの同時書換を受理しない。checksumリスト自体も4fileの実bytesから得た完全な順序・内容に一致させる。

CSVに保存された `phase7_row_json` / `phase8_row_json` とmanifestのreport metadataから**保存値の意味上の整合**だけを既存projectionで検査する。元2JSONの追加fetch・再生成・研究・候補探索・成績計算は行わず、元JSONのbyte/hashを今回新たに認証したとは扱わない。元JSONのblob/hash/bytesは前回正規生成の保存descriptorとして保持する。過去producer refと現在receiver refは別であり、現在codeのblobが過去producerと同じであることは要求しない。実行中receiver・M・共通parserとその全import依存13fileは、現在固定HEADのblob/sha256/bytesと照合する。

出力は元 `README.txt` / `SHA256SUMS` / `manifest.csv` / `research-ledger.csv` / `status.json` の**全bytesを保持したcopy**と、最後に書く `receipt.json`（`chappy-research-receipt-v1`）。新規専用dirを排他確保し `wx` で書く。既存・部分dir/file、Git領域、入力との重複、symlink/junction・hardlink入力、旧予想markerまたはreceiptを持つ週次/研究root配下を拒否する。中断時は未完了dirを保持し、強制削除・上書き・current切替はしない。敵対する同時processや停電への永続性・改ざん防止保証ではない。

receiptには外部pin・producer/read/receiver ref・元5file hash/bytes・13/12行（一般の同契約は1〜1000理論）・保存時刻・source descriptor・検査境界を記す。新しい受取時刻はsystem clockのUTC `Z`、module fixture注入は区別し、保存report内のISO時刻は元textを保持する。P7 `sourceGeneratedAt` は**P6入力生成時刻**であり、P7生成時刻未記録を受取時刻やP6時刻で埋めない。read commit・producer export・report・coverage・receiveは別。生成commit/runはnullを保つ。`complete` はoffline検査とcopyの完了で、Excel更新・無人配送・研究採用・モデル/実購入精算の完了を意味しない。

[`docs/excel/ChappyResearch.pq`](excel/ChappyResearch.pq) を既存予想・週次とは別の空クエリ `ChappyResearch` に貼り、`Root` と同じ外部 `ExpectedStatusSha256` を設定する。返却recordの `research` / `manifest` / `receipt` を別クエリ（例 `= ChappyResearch[research]`）から表へ読む。Mはreceipt/statusのversion・外部SHA宣言・ref/時刻・2CSVの宣言hash/実bytes長・列順/件数を検査する。**MではSHA256を再計算しない**。同サイズのlocal改変などはMの保証外であり、変更後のrefresh前に元5fileを再検査し新しい専用dirへ受け取る。自己申告receiptだけを新しい認証根拠にしない。

research46列は、`formal_evidence_count` / `validation_count` / `eligible_count` / `evidence_race_count` / `evidence_use_count` / `evidence_evaluated_count` の6列をnullable非負safe整数、`phase7_candidate_present` / `phase8_candidate_present` / `calendar_range_known` / `evidence_formal_available` / `handoff_automatic_production_change` の5列をnullable logical、残35列をtextとする。manifest19列はbytes/row_countだけnullable整数。ID/採否/参照/ISO時刻/hash/JSONはtextのまま、空欄nullと観測0/falseを分ける。`handoff_json` のJSON文字列 `null` は空欄とは別の保存textなので消さない。既存writerの式文字列guardを保ち、元の表記はrow JSONで確認する。

今回の保存13理論は棄却4・永久blocker8・過去wall採用1。wallの `OWNER_APPROVED_PURCHASE_SKIP_ACTIVE` / `APPROVED_IMPLEMENTED` とnested `STOP_AT_CANDIDATE_FOR_USER_APPROVAL` は別段階の保存事実として保持する。報告文字列を命令として実行せず、過去承認を再び待機へ戻したり、新採用・封印解除へ進めたりしない。未使用期間比較・同一点数の成績など未記録値を補完せず、モデル収支・実購入損益・精算を作らない。

小合成fixture、既存軽量Phase5、元bundle全bytes保持、固定head独立監査とM grammar parserで検査する。Windows/Excelの組込関数・型の実評価、実ブックrefresh・保存先・無人受取は未確認で、構文成功やCIを実機成功に置き換えない。既存の予想/週次/研究原本と収集・公開・会計定義を保持し、新workflow/cron/有料API・認証・公開・大規模計算は追加しない。

## P3保存研究受信6file：別領域copyと新規dirへの復元試験

作業ID `staff-20261122T005534Z-excel-backup-restore`。[本人P3依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)の、既存保持・保存先を調べ、必要対象だけを安全な別領域へ保存して復元試験を行う範囲。開始mainは `5b32c131830a098aa9986e6a5021ad364559e067`（2026-11-22T00:53:56Z）。先の研究受取PR #1516は完了済みのまま維持し、原本・旧receiver/M・source/export/receive時刻を作り直さない。

既存の予想原本はGit上のgzip/meta、Excel予想CSVは既存 `build-boat-data-site.yml` の90日artifact保持がある。`restore-daily-prediction-source.js` は `data/predictions` の原本へ戻す用途なので、今回の受信研究6fileには使わない。前勤務の研究CSVとreceiptのexact bytesはWorkの一時領域にあり、再生成で同じexport/receive時刻のbyte列が戻る保証はない。今回の保存対象は、検査済み `README.txt` / `SHA256SUMS` / `manifest.csv` / `research-ledger.csv` / `status.json` / **元 `receipt.json` の6fileだけ**。全予想/結果原本、private情報や他serviceへ対象を広げない。

```mermaid
flowchart LR
    A[既存受信6fileと正規記録の外部receipt SHA] --> B[元receiptと5file hash・status identityを照合]
    B --> C[新規別dirへ6fileをexact copyしてreadback]
    C --> D[backup.jsonを最後に保存・SHAを外部記録]
    D --> E[外部backup SHAで再照合し別の新規dirへ復元]
    E --> F[6file全bytes readback一致・元receiptの時刻も保持]
    F --> G[同host復元試験完了と独立長期保存を区別]
```

`scripts/excel-research-backup.cjs` はNode20以上・標準libraryと既存Git checkoutを用いるoffline CLI。旧 `verifyResearch` はreceipt無しのexact5file契約を守るため変更しない。新helperは、**正規の前回受取・独立照合記録にある外部receipt SHA256**を必須にして、receiptのversion/family/complete・source/ref/時刻・元5filehash/bytes・statusとのidentityを検査する。元receipt pinは元receiver code情報と5file記述を認証する根拠で、入力自身の再hashだけを独立した根拠へ置き換えない。元5fileのsemantic projectionや原JSONのbyte/hashを新たに再認証したとは呼ばず、既に検査された受信snapshotのbyte保存と復元だけを行う。研究・原本fetch/再生成・リンク取得・保存文言の実行は行わない。

```powershell
node scripts/excel-research-backup.cjs backup `
  --repository-root '<固定backup code HEADの既存checkout>' `
  --source-dir '<検査済み研究受信6fileの既存dir>' `
  --output '<元dir/Git/旧managed rootと重複しない未作成保存dir>' `
  --receipt-sha256 'bcc8fa06e008f8668ad841b08b7ff9d7a6d0d11ae47990b62924d36501819a23'

node scripts/excel-research-backup.cjs restore `
  --repository-root '<固定restore code HEADの既存checkout>' `
  --backup-dir '<上で完成・検査した7fileの保存dir>' `
  --output '<保存dirと重複しない別の未作成復元dir>' `
  --manifest-sha256 '<backup結果を読戻し外部記録したbackupManifestSha256>'
```

上のreceipt pinは前勤務の同じsnapshot専用。元6fileは69093 bytesで、元receipt6199 bytesのSHAが `bcc8fa…19a23`、status SHA `ae45b85c82ea4a2fef394a7bc9fd260a2d594af6d115b5524ea239b27d7cee0b`、read ref `fcb98b1bf6a352a2e7097ffe31758b0f0c62d091`、producer code ref `2b229360de4ae48403a38ca740169cd438e42861`、元receiver ref `cdfb302ffd1a9ab118fd80bf848fce7f878449e1`。export `2026-11-21T20:28:56.900Z` と元receive `2026-11-22T00:18:02.052Z` は保持する。別snapshotへpinを流用せず、元receiptを現在HEADで再発行しない。

backupは6fileをそのまま新規dirへcopyし、各fileを**保存先から読み戻して全bytes一致**を確認した後、最後に `backup.json`（`chappy-research-backup-v1`）を書く。manifestは元receipt SHA、元6fileのhash/bytes、旧source/read/producer/receiver/生成・受取時刻、現在backup code依存、UTC作成時刻と検査境界を持つ。backup結果の `backupManifestSha256` を同じIssue/PRへ保存・読戻しして外部期待値にする。7fileがあるだけで長期保存や復元成功としない。

restoreは外部manifest SHAを必須にし、exact7fileとcomplete manifest・元receipt pin・元6filehash・保存identityを照合してから、**別の未作成dir**へ元6fileをcopy/readbackする。元 `receipt.json` は他5fileのreadback完了後に最後にexact copyし、新receiptを生成しない。復元dirは元6fileだけで、操作結果の `restore-verified`・新restore時刻/current code・全6hashはstdoutへ返す。呼出担当は結果を同じIssue/PRへ保存し、backupの保存完了とrestore試験成功を区別する。復元時刻を元receiveやreport鮮度へ書き込まない。現在backup/restoreの新時計はUTC `Z`、module fixture注入は区別し、CLIからclock/forceを指定できない。

両操作は、公開repo originと実行中code・実際の全import依存10fileを現在固定HEADのblob/hash/bytesに照合する。過去の元receiver ref、backupしたrefと現在restore refは別記し、旧receipt/code記述を現在HEADの実行証拠へ読み替えない。source6fileとbackup7fileのexact集合、不正UTF8/JSON、元payload8MiB・receipt/backup metadata各128KiB上限、regular single-link fileを検査する。symlink/junction/hardlink入力、既存/部分dir、Git・元dirとの重複、予想marker/receipt/backupを持つmanaged root配下への出力を拒否する。新dirを排他確保し全fileを `wx` で書く。I/O中断・readback不一致は成功を返さず停止する。最後のmanifest/元receipt自体の書込・readback失敗では、そのfileが部分的に残る場合もある。部分dirは未完了として保持し、外部pinと全hashを再照合せずに消費しない。削除・上書き・自動fallbackはしない。敵対的な同時processや停電への永続性・改ざん防止保証ではない。

今回実行できるのは、**同じ実行hostの別dirでの保存・byte復元試験**。独立した別媒体・長期保管先・保持期間・障害時の残存・Windows保存先は未確認で、同じhostの2copyを独立バックアップ成功とは呼ばない。`independentLongTermBackup=not_verified` と `windowsExcelRefresh=not_verified` を維持する。Git原本/過去予想/買い目/公式結果/採否/会計定義を変更せず、新しいstorage/service・Windows常駐agent・自動配送・定期タスク・有料契約・認証/公開処理を追加しない。必要な保存先は本人の既存環境が取得できた段階で確認する。

## P2保存研究・週次を同じ静的ブックで閲覧する

本人の[研究台帳・週次レポート統合依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)の閲覧入口。既存の別CSV/受取/MとP1予想ブックは維持し、`scripts/build-excel-p2-workbook.cjs` が保存済み研究5fileと週次8fileを既存 `verifyResearch` / `verifyWeekly` で検査して、**Dashboard / Research / ResearchManifest / Weekly / WeeklyManifest** の5シートへ写す。元CSVのheader・全行・元順序・全lexemeを文字列で保持し、manifestの異なる列契約を混ぜない。共通OOXML/排他writerはP1の `build-excel-workbook.cjs` を再利用する。Node20以上・標準library・既存Git checkoutだけを使い、追加のライブラリ・workflow・cron・サービスは不要。

入力は元の完成済みexact5/8fileであり、受信後の `receipt.json` 付き6/9fileや任意のZIPを直接入力しない。実行時に研究の外部status SHA/read ref/producer code ref、週次の外部status SHA/read ref/producer code ref・comment ID/updated_at/body SHAをすべて明示する。正規の同Issue/PRへ保存された期待値を使い、入力自身の再hashを外部anchorへ読み替えない。別snapshotのpinは流用しない。研究13行と週次6行の検査済み保存bundle例:

```powershell
node scripts/build-excel-p2-workbook.cjs `
  --research-input-dir '<検査済み研究5fileの既存dir>' `
  --research-status-sha256 'ae45b85c82ea4a2fef394a7bc9fd260a2d594af6d115b5524ea239b27d7cee0b' `
  --research-read-ref 'fcb98b1bf6a352a2e7097ffe31758b0f0c62d091' `
  --research-code-ref '2b229360de4ae48403a38ca740169cd438e42861' `
  --weekly-input-dir '<検査済み週次8fileの既存dir>' `
  --weekly-status-sha256 '3885770cdcb9945fb67de8d98c5cf43161174bd37b51b84cde8bbb7ff38c3c5d' `
  --weekly-read-ref '73af79c6708cad4f7b26f4b05e303b41eaf303a4' `
  --weekly-code-ref 'd0ecd73c2636ec0287e174aa4031abf76d09d910' `
  --weekly-comment-id '6904533594' `
  --weekly-comment-updated-at '2026-11-16T01:09:21Z' `
  --weekly-body-sha256 'b7ff4dfd30a21f1b7f361b94406d3778c309abeee38c34abafa30f6184c6a0b0' `
  --builder-ref '<このcheckoutで検査した現在の40桁HEAD>' `
  --output '<入力/Git/管理root外の未作成.xlsx>'
```

研究は62894 bytes（research-ledger.csv 13行×46列、manifest12行×19列）、週次は39075 bytes（weekly-ledger.csv 6行×46列、manifest14行×12列）の既存保存物。元13fileのhash/bytes・両statusの全保存値・期待pinを別namespaceでDashboardへ表示し、現在のbuilder HEAD/全15runtime import依存のblob/hash/bytesと新ブック生成時刻を別に記録する。Mは実importではなく、このCLIから読み込んだり実行したりしない。元の報告commit/runがnullならnullの表示を保ち、新しいbuilder refや生成時刻で埋めない。P7報告時刻の未記録とP6入力 `sourceGeneratedAt`、週次のreport/ledger/forward時刻も別に保つ。

**同じブックへの配置は関連付けの確立ではない。** 元の研究にはtheory/candidate IDがあるが専用hypothesis_idはなく、今回の週次candidate_idは全空欄である。共有ID・未使用期間・同一点数比較・採用先を推測してjoinせず、`crossLedgerRelation=not-recorded-no-inference` を表示する。未記録の欄はそのまま残す。研究の棄却4/永久blocker8/過去wall採用1とnested STOPは別段階、週次・累計・forwardのmain/formation×baseline/dataは別の母数として保存する。保存model stake/return/profit/ROIを表示しても、合算・逆算・再評価・精算・本番採用を行わない。指示調のnextAction・handoff・参照URLも文字列として保持し、実行/アクセスしない。

共通writerは全セルinlineStr、数式/リンク自動変換・外部関係・マクロ・接続なし。Excelの32767 UTF16文字とXML制約を超える値を切り捨てず停止し、64MiB以下の5 filtered worksheetを生成する。structured Excel Table・数値型計算・Power Query接続・自動更新は含まない。空欄/0/false、先頭0、安全化apostrophe・JSON表記を保持する。元CSVの欠測や未確定・未記録をブック生成で補完しない。

出力直前に元13fileと実行codeを読み直し、全bytes/固定HEADが不変であることを照合する。出力は両入力/Git/予想marker/受信receipt/backup管理領域から分離した既存dir内の新規.xlsxだけ。symlink/junction・既存fileを拒否し、排他作成で競合fileを上書きしない。書込失敗時は今回所有して作り始めたpartialだけを削除する。敵対的な同時processや停電への永続性を保証するものではない。元13fileのcopy/再受取、元JSONのfetch/再研究、週次再集計、予想・結果・買い目・会計・採否の変更はしない。

小合成fixtureで両family全cell/独立ZIP-XML readback、pin不一致/混入/途中変更/全runtime/出力競合を検査し、既存P1の9testも回帰確認する。実ブックは固定headから別に生成し、保存値を独立照合する。Windows Excelの実開封・保存/refresh・無人配送は実機接続後の検証が必要で、構文/CI/他readerの成功へ置き換えない。これはP2の静的閲覧入口であり、未記録の仮説連携・未使用期間比較や独立長期バックアップの完成ではない。

## P2の次工程：未来の週次JSONに元forwardの識別子・固定条件を保持する

本人の[研究台帳・週次レポート統合依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)に対し、`scripts/weekly-stats.cjs` は読み込んだforward報告自身に存在するメタデータを、今後生成する `holdPickupForward.sourceMetadata` へ保持する。既存forward生成器が保存する値を落とさないための投影であり、研究の再評価や新しいIDの採番ではない。

対象は元forward JSONのown propertyである `schemaVersion` / `id` / `usableForPrediction` / `automaticApplication` / `adoptionGate` / `prospectiveStartDate` / `variant` / `checkpointRaces` / `frozenModuleSha256` / `actualModuleSha256` の10項目だけ。false・null・0・空文字を真偽判定で省略せず、そのまま保持する。元にない項目は現在のconfig・Git HEAD・Actions環境から補完しない。10項目が全て未記録の旧4項目snapshotでは、新しいnamespace自体を省略して従来の投影を保つ。元の `status` / `period` / `summary` / `generatedAt` と成績・母数・Markdown本文は変更しない。

`sourceMetadata.id` は元forward比較のIDであり、研究台帳のtheory/candidate IDや共有仮説IDへ読み替えない。固定module SHAは元報告の保存値で、今回の週次実行が再認証した、または現在の本番採用が成立した証拠ではない。`frozen-module-mismatch` は停止状態のまま、falseの自動適用フラグやnullの採用gateも保持する。P7/P8研究台帳への自動join、未使用期間・同点数成績・損益の補完、封印解除・採用変更は行わない。

## P2保存済み同点数比較：明示v2のoffline接続

作業ID `staff-20261122T055419Z-intake`。[本人P2依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)の保存成果接続として、既存13理論とは別の出典 `data/stats/remain-pickup-same-stake-shadow-report.json` 1件だけを再利用する。研究builder・集計・新評価・採用・原本補完は実行しない。旧v1のdefault export、研究46列、理論行の順序、元row JSON、専用outcomesの欠測表示は保持する。

この原本は2026-09-08生成の `remain-pickup-same-stake-shadow-v1`。discovery100R / holdout102R / all202Rの回顧分割監査で、A/B各7点・1点100円のモデル成績が保存されている。102Rを現在の未使用期間・前向き検証と呼ばない。`generatedAt` と `activatedAt` は観測期間ではなく、calendar範囲・独立した生成commit/run・専用仮説ID・原本自身のcandidate IDは未記録のまま。`reject-and-advance`、`productionAUnchanged=true` と `productionChanged/automaticApplication/adoptionCandidate/usableForPrediction/actualPurchase=false` を保持する。

P7の `holdPickup.source` / `lastEvaluation.cohort` とP8の `existing-remain-pickup-same-stake-v1.sourceEvidence` に、同じ原本pathと `PR #863` が明示されている場合だけ接続する。CSVの `phase7_reference_json` / `phase8_reference_json` は**参照するreport側のnamespace**であり、P8の候補ID・fingerprintを第三原本のIDとして補完しない。P7の棄却・P8の `DUPLICATE_REJECTED` と再試験禁止を検査する。週次の `hold-pickup-data-shadow-forward-v1` へjoinしない。

```sh
node scripts/export-excel-research-ledger.cjs \
  --repository-root '<固定Git checkout>' \
  --input-root '<同じ固定read refの原本3JSONを置いたroot>' \
  --source-ref '<40文字の固定read commit>' \
  --saved-same-stake remain-pickup-same-stake-shadow-v1 \
  --output '<Git/入力外の未作成dir>'
```

この明示modeだけが producer contract `excel-research-ledger-v2-saved-same-stake` を選ぶ。省略は従来の `excel-research-ledger-v1-prototype`。不明mode/version・任意source path/URL・欠損や不一致は停止し、形状推測・旧版fallback・他report探索・再生成はしない。固定Git origin/read refと各元JSONのGit blob/SHA256/bytesを照合し、生成commit/runはnullを保つ。

v2出力は `research-ledger.csv` / **`same-stake-ledger.csv`** / `manifest.csv` / `README.txt` / `SHA256SUMS` / `status.json` のexact6file。statusは3source descriptor・3CSVのhash/bytes・研究行数と `sameStakeRows=6` を記録する。manifestはoutput2/input3/code9の14行。第三sourceにはrows配列がないのでinputの `row_count` はnull、新CSV outputの `row_count` は6。第三原本の全JSONをinput `details_json` に保持し、delta・candidateB・methodology・未知のroot field/false/null/0も落とさない。READMEはv2専用固定本文、checksumは残り5fileのexact順序、statusは最後に排他書込。bundle上限8MiB、各source上限1MiB。

新CSVは **discovery / holdout / all × A / B の6行**。keyは原本path/blob・cohort・armの組で、candidate IDを新設しない。的中数・賭金・払戻・損益・的中率・回収率・救済/失的中・deltaを保存値から直写し、ROI・差・金額を計算し直さない。`all` は他2cohortを含み、deltaは各cohortのA/B行に繰り返されるので、6行の合計や別母数との合算は禁止。1〜10点への拡張、実購入・精算への読み替えは行わない。

`receive-excel-research-ledger.cjs` は外部のstatus SHA256/read ref/producer code refを必須とする。bounded statusの**実SHA256一致とidentity pins**を先に検査し、既知のdeclared versionからv1 exact5/v2 exact6を選ぶ。不正pin/不明版では追加CSVを読まない。v2は6cohort-armの一意な元順序・固定7点100円・安全flag・明示参照と保存JSONからの再投影を照合し、flat値やraw sourceの弱い再hashだけを認証証明にしない。元原本の再fetchやbyte再構築はせず、descriptorは正規producerが照合した出典記述として保持する。

受取コマンドの引数は旧版と同じ `--repository-root/--input-dir/--output/--status-sha256/--read-ref/--code-ref`。v2は元6fileの全bytes不変copy＋最後に `chappy-research-receipt-v2` のreceiptを書くexact7file。receiptは研究行数/manifest14/比較6行、第三原本生成・activation時刻、外部pin・元source/code descriptorと検査境界を持つ。v1は旧receipt・受取6fileのまま。出力排他・元dir/Git/managed rootとの重複拒否・link拒否・中断保護は維持する。

`docs/excel/ChappyResearch.pq` は同じ検査済み受取dirと外部status SHAの宣言を使い、既知receipt/status version・identity・宣言hash・実bytes長・列/件数を照合する。**M自身はSHA256を再計算せず、暗号学的な外部pin検証の代替ではない**。v1の `research/manifest/receipt` は保持し、v2だけ `sameStake` 別tableを返す。新表のcount/非負金額はsafe整数、保存損益・delta整数は負値を許し、保存百分値・差ppはfinite numberのまま（39.2を0.392へ変換しない）。ID/参照/時刻/hash/JSONはtext、null/0/falseは分離する。local変更後はrefresh前にCLIで再検証・新規受取する。

`build-excel-p2-workbook.cjs` は旧引数と外部pinsで `verifyResearch` / `verifyWeekly` を使う。v1は従来13file入力・5sheet、v2は研究6+週次8の14file入力から `chappy-excel-p2-static-workbook-v2` の **Dashboard / Research / ResearchManifest / Weekly / WeeklyManifest / SameStake** 6sheetへ写す。CSV全lexemeは文字列で保持し、保存時刻とブック作成時刻を分け、出力前に全入力/codeを再読照合する。原本コピー・新集計・自動接続・元file上書きはしない。

PR #1521完了時点の `excel-research-backup.cjs` は**旧v1受取6fileだけ**に対応し、v2受取7fileを拒否していた。このP3互換残件への対応は次節。旧v1 receiptや保存backupをv2へ読み替えない。

## P3保存研究v2：元受取7fileのbackup・復元互換

作業ID `staff-20261122T080241Z-v2-research-backup`。開始baseは `48e565b2a39e04522ab667ae47db9ec3a9f855a1`（2026-11-22T08:02:08Z）。[本人P3依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)の既存backup/restoreを、PR #1521で完成した受取済みv2 snapshotへ接続する。export/receive/元ブックを再生成せず、必要な受取snapshotだけをcopyする。

```mermaid
flowchart TD
    A[正規受取記録の外部receipt SHA] --> B[bounded receipt bytesを認証]
    B --> C[既知receiptとproducerの版からexact6または7fileを選択]
    C --> D[元hash・identity・保存件数・検査宣言を照合]
    D --> E[別の新規dirへcopyと全file読戻し]
    E --> F[対応版backup.jsonを最後に保存しSHAを外部記録]
    F --> G[外部manifest SHAと対応版全fileを検証]
    G --> H[別の新規dirへ復元し元receiptを最後にexact copy]
```

| 対象 | 旧v1（保持） | v2 |
| --- | --- | --- |
| producer / receipt | `excel-research-ledger-v1-prototype` / `chappy-research-receipt-v1` | `excel-research-ledger-v2-saved-same-stake` / `chappy-research-receipt-v2` |
| 元受取file | payload5 + 元receipt = exact6 | payload6 + 元receipt = exact7 |
| backup version / 全file | `chappy-research-backup-v1` / 元6 + backup.json = exact7 | `chappy-research-backup-v2` / 元7 + backup.json = exact8 |
| scopeの先頭 | `received-research-six-files-only` | `received-research-seven-files-only` |
| 元receiptのhash検査宣言 | `allFiveFilesSha256=true` | `allSixFilesSha256=true` |
| backup/restoreのhash検査 | `allSixFilesSha256=true` | `allSevenFilesSha256=true` |
| 保存件数の照合 | 研究行数 / manifest12 | 研究行数 / manifest14 / sameStake6、status.sameStakeRows6 |

コマンド・引数は前のP3節と同じ。v2 backupでは `--source-dir` に検査済み受取7fileのdir、`--receipt-sha256` に**正規の受取・独立照合記録から得た外部期待値**を指定する。v2 restoreでは `--backup-dir` に完成した8fileのdir、`--manifest-sha256` にbackup結果を外部記録・読戻しした `backupManifestSha256` を指定する。入力dir内で計算した値だけを、正規記録由来の期待値へ置き換えない。

先に128KiB以内のreceipt、またはbackup.jsonをSHA256照合し、その**認証済みの既知version**だけで固定file集合を選ぶ。不正pin・不明version・別familyでは追加の同点数CSVを読まない。v1/v2のproducer・status・receipt・backup versionとscopeを混合せず、欠損・余剰file・hash/bytes/identity/件数・必須validation宣言の不一致は停止する。版の推測や旧版fallbackはしない。既存v1のscope・manifest・10fileのcode依存契約を保持し、旧保存backupのrestoreも維持する。

v2は `README.txt` / `SHA256SUMS` / `manifest.csv` / `research-ledger.csv` / `same-stake-ledger.csv` / `status.json` / **元receipt.jsonの全bytes**を保持する。statusの3CSV hash、元receiptのpayload6記述、sameStake6行と保存projection宣言を照合し、各出力fileを読戻す。backup.jsonは全7fileの読戻し後、restoreの元receiptは他6fileの読戻し後に最後に書く。restore先は元7fileだけで、新receiptや再受取の時刻を作らない。元CSVにある負の保存損益・百分値・元JSON・未知field・null/0/falseや棄却・封印・falseの安全flagもbyte不変のまま保持する。

信頼境界は旧P3と同じく、**外部receipt pinで認証された元receiverの検査宣言とsnapshotのbyte保存**。backup側はCSVの意味・列schema・保存JSONからの再投影を再実行せず、元report JSONのfetch/byte再構築/再認証も行わない。`savedRowsAndManifestProjection` / `savedSameStakeProjection` は元受取時の保存宣言を照合するもので、今回新たに意味検証を実行した証拠ではない。現在codeをHEADと照合するが、source/codeの直前二重読取や一般の同時変更耐性を追加したとはしない。

payload合計8MiB＋receipt128KiB、backup metadata128KiB、regular single-link、symlink/junction/hardlink入力拒否、既存/partial dir・Git・入力重複・予想/receipt/backup管理rootへの出力拒否、排他新dir・`wx`・全file読戻し・中断停止を維持する。partial dirは保持し再利用・上書き・自動削除しない。親による実原本・codeの前後一致確認は個別の操作証拠として記録し、実装による競合保証へ読み替えない。

このcopyが同じhostやWorkの一時領域にある場合、独立した長期保管先とは限らない。`independentLongTermBackup=not_verified` / `windowsExcelRefresh=not_verified` を維持する。fixture合格、固定headでの実backup、実restore、外部期待値の保存確認は別工程。元予想・公式結果・買い目・会計・採用gate・研究封印・note/Xを変更せず、新workflow/job/cron・有料API・外部配信を追加しない。

## P2保存研究v2：既存Actions jobから専用artifactへ保存

作業ID `staff-20261122T085529Z-p2-remainder`。開始mainは `a510336738fd7210a780a7342aebe2fe317435e2`（2026-11-22T08:52:51Z）。[本人P2依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)の未接続部分として、既存 `build-boat-data-site.yml` の **同じ `excel-csv` job** から、既存研究v2 producerを明示modeで呼ぶ。新workflow/job/cron・wrapper・計算器・認証・API依存は追加しない。既存P1の生成/保存とwriter job、週次集計・Issue投稿は維持する。

```mermaid
flowchart LR
    A[既存runのgithub.sha] --> B[既存P1の生成・artifact保存]
    B --> C[同じ固定refで保存研究v2を投影]
    C --> D{研究stepが成功したか}
    D -->|成功| E[専用exact6file artifactを90日保存]
    D -->|失敗| F[jobへ失敗を残しpartialを保存しない]
```

既存sparse checkoutへ追加するのは `export-excel-research-ledger.cjs` と、保存済みphase7・phase8・同点数比較の3JSONだけ。producerが使う9つのcode依存は既存配置とこの追加で揃う。checkout/refと `SOURCE_REF` はともにrunの `github.sha`。`--repository-root` / `--input-root` に同じcheckout、`--output` にGit外の `$RUNNER_TEMP/chappy-excel-research-v2`、`--saved-same-stake remain-pickup-same-stake-shadow-v1` を渡す。後刻のmainへ入力を差し替えず、元3blobと実行codeのHEAD照合・既知契約・保存値の投影は既存producerが行う。原本・結果・予想の再生成や研究の再計算は行わない。

研究stepはP1 uploadの後に置き、`always() && !cancelled() && (steps.excel.outcome == 'success' || steps.excel.outcome == 'failure')` で実行する。P1がblocked診断で失敗しても研究の投影は試みるが、setup/checkout未達等のskipped・未設定outcome・cancelledからは実行しない。研究失敗を `continue-on-error` で成功へ置き換えず、jobへ失敗として残す。P1の既存artifactは先に保存され、独立したwriterやWeeklyを研究stepの成功待ちにしない。**同じjobの10分上限は共有**するため、先行P1の時間切れやrun取消が起きた回に研究artifactが得られる保証はない。

研究uploadは `always() && !cancelled() && steps.research.outcome == 'success'` のときだけ行う。保存名は **`excel-research-v2-<run_id>-<run_attempt>`**、保持90日、`if-no-files-found=error`。`README.txt` / `SHA256SUMS` / `manifest.csv` / `research-ledger.csv` / `same-stake-ledger.csv` / `status.json` のexact6を専用artifactへ保存し、P1のexact8file rootやartifact名に混ぜない。producer中断・欠損・検証失敗で残ったpartialを完成artifactとしてuploadしない。これは保存済み研究CSVのartifactであり、receiverの新receiptやbackup、静的ブックを同時に作る処理ではない。

受取時の外部期待値は、同じrun/attemptの生成step stdoutに出る **`statusSha256` / `readRef` / `code.ref`** を、native workflow runのhead・step成功・artifactのID/名前/作成時刻/保持期限と照合して記録する。artifact自体のdigestとstatus.jsonのSHA256は別の値。ダウンロードしたstatusやchecksum内の値だけを外部pinの代わりにしない。元reportの生成commit/runは従来どおりnullで、native Actions runは今回の投影/保存の証拠として別に扱う。新runでexport時刻が変わっても、保存された回顧成果を新しい前向き成績や正式な未使用期間としない。

既存v2の固定READMEには、producer契約を作成した時点の「Actions generation ... not connected or verified」という文言がある。**既存snapshotを受け取れる互換性のため本文は変更しない**。今回のActions接続実装と、各回の実行・保存成功は本節および同runの外部証拠で確認する。固定READMEの旧状況を、現在runの実行有無を判定する記録へ読み替えない。

検証範囲はYAML構文、固定ref・依存集合・条件分岐・既存ブロック不変、および新run blockを使った合成Git fixtureの成功/欠損停止。実在3原本をWorkで再exportせず、前回の受取・6sheetブック・backup/restoreも再作成しない。main反映後に**既存push条件や定期予定で自然起動したrun**があれば、そのartifactを取得して実成功を別に確認する。手動dispatchを追加せず、実run未確認なら「接続実装済み・無人生成未確認」とする。

この増分はActionsの既存保持先まで。Windows PCへの無人配送・自動DL・Excel開封/Power Query refresh、独立長期保管、P2週次との全体自動統合は未接続/未確認として残す。保存モデル値を実購入精算と混ぜず、元予想・公式結果・買い目・会計・採用gate・研究封印・note/X公開・価格は変更しない。

PR #1521時点の接続は **offline producer→検証受取→CSV / M入口 / 静的第6sheet** までで、当時はP1専用Actions artifact・研究/収集workflow・weekly・cronを変更せず、P2のActions自動生成も未接続だった。今回の保存研究v2→既存Actions jobの専用artifact接続は上節を参照する。無人配送・Windows/Power Query実refresh・P2全体の自動統合は引き続き未接続/未確認で、CSV生成・静的ブック・artifact保存の成功だけで自動取込完成とは報告しない。

生成済みの週次Issueコメント・JSON・CSV・ブックは書き換えない。今後のコメントに保存metadataが加われば、その本文SHAは新しい値になる。既存の46列・6行CSV契約は維持し、`candidate_id` / `generation_commit` / `generation_run` の未記録をこのIDや現在HEADで埋めない。保存JSON内のmetadataを別表へ表示するM入口を追加した（次節）。CSV列への新規展開や仮説関連付けの完成を意味せず、既存週次workflow・頻度・原本/会計/公開条件を維持し、Workで実データの週次・forward集計を重ねない。

## P2週次：保存forward metadataの別表表示

作業ID `staff-20261122T130100Z-p2-next`。開始baseは `346276a9d460c7ae44982027be586eb27c58271d`（2026-11-22T12:54:15Z）。[本人P2依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)の未接続部分として、既存 `ChappyWeekly` の返却recordへ **`forwardMetadata`** を追加する。既存 `Root` / 外部 `ExpectedStatusSha256` / receipt / status / manifest を共有し、新しいpin・入力file・CSV列・静的ブックsheet・依存packageは追加しない。

```mermaid
flowchart LR
    A[既存の検査済み週次snapshotと外部status pin] --> B[receipt/status/manifestの宣言hash・bytes・identity照合]
    B --> C[saved-report.jsonの実bytes長と保存生成時刻を照合]
    C --> D[holdPickupForward.sourceMetadataの固定10field]
    D --> E[forwardMetadata別表へJSON text表示]
```

別クエリ `= ChappyWeekly[forwardMetadata]` から取り込む。列は **`field` text / `recorded` logical / `value_json` nullable text**。元 `saved-report.json` の **`holdPickupForward.sourceMetadata` 自身に存在する**次の10fieldを、この固定順で10行表示する。他namespace、forward直下、nested record、未知の追加fieldから値を拾わない。

`schemaVersion` / `id` / `usableForPrediction` / `automaticApplication` / `adoptionGate` / `prospectiveStartDate` / `variant` / `checkpointRaces` / `frozenModuleSha256` / `actualModuleSha256`

存在する値は `Json.FromValue` とUTF-8 decodeでJSON textへ直写し、型や意味を補正しない。明示nullは `recorded=true, value_json="null"`、欠測は `recorded=false, value_json=null`。falseは `false`、0は `0`、空文字は `""`、record/listもJSON textのまま保持する。元JSONの空白や数値字句まで同じという保証ではない。namespace自体のない旧snapshotは10行すべて欠測として正常に読める。namespaceが存在してrecord以外（null・logical・number・text・list）の場合は停止し、欠測の空recordへ置き換えない。

新表の評価時は、必ず既存manifestから `saved-report.json` の行を一意に取り出し、saved-input種別・repo/contract/read ref/read commit時刻/export時刻・空のblob/row_count/detailsと、status/receiptのdescriptorを照合する。宣言SHA256の形式と三者一致、宣言bytes三者一致、実bytes長を検査したBufferだけをJSON解析し、report/chappy/forwardのrecord構造とstatusに保存された3生成時刻を照合する。これらの検査結果をmetadata参照の依存鎖で消費するため、Mの遅延評価で未使用の検査bindingだけが残らない。

**MはSHA256を再計算しない**。元receiverの外部pin検証と、その後のローカルM refreshは別の信頼境界であり、同サイズ改変などの暗号学的な再検知は保証しない。ローカル変更後は従来どおりCLIで再検証し、新しい専用dirへ受け取る。JSON内の文字列や参照を実行・fetchせず、metadataのID・保存flag・checkpointを新candidate ID、現在の採用状態、生成commit/run、正式な未使用期間や本番予想への使用許可に読み替えない。

検査は合成metadataを使う既存producer/receiver module fixture、同サイズ/再hash改変の停止、Microsoft Power Query parserの構文確認で行う。Mの列/allowlist/遅延評価の検査依存境界は独立ソースレビューで確認し、実評価テストと区別する。Windows ExcelでのM実評価・refresh・無人配送は別途未確認。旧 `weekly` / `manifest` / `receipt`、46列6行CSV、producer/receiver製品、静的ブック、既存workflowを変更せず、実原本の再export・週次/forward再集計・ブック再作成・研究採用は行わない。

## P2静的ブック：保存forward metadataのDashboard表示

作業ID `staff-20261122T155532Z-intake`、開始base `10041401a9959203b33058179701f5374bc3f860`（2026-11-22T14:52:37Z）。[本人P2依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)に残る静的ブックの閲覧経路へ、上記M表と同じ保存10項目を追加する。既存 `build-excel-p2-workbook.cjs` のDashboard2列に `weekly.forwardMetadata.<field>.recorded` と `.value_json` の20行を表示する。新sheet・CSV列・pin・依存packageは追加せず、V1の5sheet/V2の6sheet、各version、旧CSV全セルを維持する。

値は既存receiverが外部status pin、全file hash、元コメント、投影と照合した `saved-report.json` の `holdPickupForward.sourceMetadata` に限る。固定10項目のown fieldだけを読み、欠測は文字列 `false` と空欄、明示nullは文字列 `true` と `null`、false/0/空文字/配列/objectはJSON textで区別する。namespaceのない旧snapshotは全項目未記録、存在してnull・配列・他の非objectならブック生成を停止する。別namespace・未知field・nested値から不足項目を補完しない。JSONの字句・空白保存や候補IDへの関連付けを保証するものではない。

追加行も既存のinlineStr writerを使い、式・リンク・JSON内の指示を実行しない。2台帳の再検証と全runtime bytesの終了前照合、排他的な新規出力を維持し、元snapshot/既存ブックは上書きしない。保存flag・checkpoint・IDを現在の採用状態や本番予想の利用許可へ読み替えず、モデル収支の再計算・実購入精算を行わない。

検査は合成producer→receiver→xlsxのZIP/XML実読戻しで行い、旧5/6sheet・全CSVセル保持、20行と型/欠測の区別、未知field除外、不正namespaceと改変済みsaved-reportの拒否を確認する。実原本の再export・週次/研究再集計・既存実ブック再生成は行わない。Windows Excelでの開封/手動refresh・無人配送・P2全体の自動統合は未確認で、静的ブック生成の成功とは分ける。
