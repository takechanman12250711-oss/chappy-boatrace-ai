# 公式結果・health・CSVの券種と払戻欠測

対象は本人P0依頼 [Issue #1503/comment7056621365](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)。保存予想や実結果を再生成せず、同じ小合成1レースのHTMLだけを変えて検査する。

## 現経路が確認する範囲

| 経路 | 確認するもの | その成功だけでは確認できないもの |
| --- | --- | --- |
| `daily-health-check.cjs` | workflowの成功・時刻、見張りIssue、EVの日付ファイル更新 | 公式結果本文、券種ごとの払戻、全場全Rの完全性 |
| `api/result.js` の `parseResult` | 着順・ST・決まり手・3連単の組番と払戻 | 3連複・2連単・2連複・拡連複・単勝・複勝の払戻 |
| `analysis-input-contract.js` | 公式出典・有効組番と締切前予想の既存結合条件 | 払戻の完全性や実購入精算 |
| CSVの `resultView` | 公式出典・URL/レースID・確認時刻/締切、3連単払戻の数値、返還/同着などの隔離 | 他6券種の完全性、実購入精算 |

他6券種はこの経路で未対応であり、公式ページで欠けていたという判定ではない。未対応を0円、外れ、確定済みへ変換しない。`tickets.csv` の中心・追加・参考などの保存区分は予想プールの区分で、7種類の勝式を表すものではない。`finished` やhealthの「異常なし」を全券種完全取得の証明に使わない。

## 払戻欠測が0へ変わる境界の修正

従来のparserは、3連単の組番と3艇の着順がある場合、払戻spanがない・空・空白でも `payoutText=''` を共通 `toNumber` へ渡した。`Number('')` は0となるため、CSVの既存の欠測隔離を通過して `finished`・`csv_analysis_eligible=true` になった。通貨記号だけや「未取得」など、ASCII数字の根拠がない文字列も同様だった。

`parseTrifecta` の払戻変換だけにASCII数字の有無を確認する条件を加え、その根拠がない場合は `payout=null` を保持する。全角数値形式はこのparserでは未対応のままnullとする。共通 `toNumber`、元の `payoutText`、組番・着順・ST・不成立判定、`resultAvailable`・`status` は変更しない。明示された `¥0` は0を維持し、通常の `¥1,230` も1230のまま。

| 同1レースの払戻HTML | 修正前parser → CSV | 修正後parser → CSV |
| --- | --- | --- |
| spanなし・空・空白・数字なし | 0 → `finished`、CSV適格 | null → `review_required/finished-result-incomplete`、CSV不適格 |
| 明示 `¥0` | 0 → `finished`、CSV適格 | 同じ |
| 明示 `¥1,200` | 1200 → `finished`、CSV適格 | 同じ |

払戻欠測でもparserの結果状態は従来の `finished` を保持する。既存公式結合件数・`legacy_ledger_basis_eligible` も維持し、CSVの追加検証だけが欠測を隔離する。`coverage.missing_reason` は保存元の存在を示す別概念で、払戻不足は `result_validation_status/result_reason` に現れる。

## 検査と保証範囲

`node --test scripts/test-ticket-type-coverage.cjs` は合成1レースとその払戻HTML変異で実parser→公式結合→CSVを横断する。コードの未変更bytesをVMで読み、healthの既存トップレベル `collect` 宣言と公開済み `buildReport` を使う。sourceの文字列置換・exports追加は行わず、GH/fs/process/console/ネットワークをVM内に閉じたmockで制御し、healthの `main`・`notify` やAPI handlerは起動しない。既存 `export-excel-csv.test.cjs` からも呼ぶため、新workflowは不要。

同じ成功workflow metadataに対してhealthは正常のまま、公式結合は1件、CSVは1coverage/1snapshot/1ticket/6boatsを保持する。正常払戻と欠測のCSV適格性、明示0、元入力・状態・元券・コードbytesの不変を検査する。既存の単独CSV払戻null検査を、raw HTML境界からの欠測検査に拡張するもの。

保存原本・過去結果の修正、全期間の再計算、他券種収集、実購入・的中率・回収率・損益の計算は行わない。購入/精算coreには別のnullの扱いがあり、この局所修正で全会計経路の安全性を確認したとはしない。合成検査成功・main反映・本番収集・Windows取込・公開確認は別である。
