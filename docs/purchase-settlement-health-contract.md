# 購入の未確定状態と日次healthの入力境界

本人の[既存データ契約・欠損検査のP0依頼](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7056621365)と、[PR #1540後の次工程](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/issues/1503#issuecomment-7116620803)に基づく1経路の監査である。入力はmain `ebf67df37ed45cfcd83b53aed8cc7e373bca8839`（生成2026-11-24 00:18:42 UTC）。作業IDは `staff-20261124T005918Z-purchase-health-contract`。

払戻欠測をpendingに保つ修正はPR #1540でmain反映済み。今回の対象は、その未確定状態を日次healthが取得する入口の有無であり、実購入の再精算や新しい監視の追加ではない。

## 固定sourceで確認した経路

| 境界 | 既存の入力・出力 | 確認できる範囲 |
| --- | --- | --- |
| 購入保存先→精算API | [`api/settle-purchases.js`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/ebf67df37ed45cfcd83b53aed8cc7e373bca8839/api/settle-purchases.js) が認証後にstoreを読み、未精算raceの公式結果を照会し、既存coreへ渡す | 欠測払戻ならpendingを保持する。HTTP 200・`ok:true`・`updatedPurchases:1`でも `summary.pendingTickets:1`になり得る。`updatedPurchases`は今回処理した未精算行の件数で、精算完了数ではない |
| 精算API→既存workflow | [`settle-purchases.yml`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/ebf67df37ed45cfcd83b53aed8cc7e373bca8839/.github/workflows/settle-purchases.yml) は5分ごとの予定と手動入口を持ち、`curl --fail-with-body`でPOSTする | YAMLは `summary.pendingTickets` を判定していない。HTTP成功、workflow全体の成功、未確定0件は別の状態。予定があることを実行成功の証拠にしない |
| GH metadata→日次health | [`daily-health-check.cjs`](https://github.com/takechanman12250711-oss/chappy-boatrace-ai/blob/ebf67df37ed45cfcd83b53aed8cc7e373bca8839/scripts/daily-health-check.cjs) の `collect` は予想/結果収集、公開、note等のworkflow・Pages・Issue metadataと既存別repoのmetadataを読む | 購入API、購入store、APIの `summary`、`settle-purchases.yml` は取得対象にない。healthの「異常なし」から購入精算の完全性を導けない |

```mermaid
flowchart LR
  A[購入store] --> B[精算API・既存core]
  B --> C[HTTP結果・pendingを含むsummary]
  C --> D[既存精算workflow]
  E[healthが取得するGH metadata] --> F[日次healthレポート]
  C -. 現在この入力接続はない .-> F
```

healthのsourceは12,676 bytes、Git blob `ce1d4ada88ca5a469d529f61d0a9c3906c387526`。精算APIは3,797 bytes、blob `2b6b2f34ea65abcce65b2745d37875be865a02c1`、coreは2,155 bytes、blob `497d7119078555fb5465d7ba0dcfb0309ba4f64f`。native取得値と人工検査に渡したbytesを照合した。

## 人工検査で固定した事実

`node scripts/test-purchase-health-boundary.cjs` は標準Node機能で未変更のAPI/core/health sourceをVMへ読み込み、人工store・fetch・GH metadataだけを注入する。実CLIのmain/notify、実gh/子process、実network、実store、sourceのfilesystem・本物の環境値を使わない。VM内だけでcollectを公開し、製品sourceは変更しない。標準出力は人工検査の結論だけで、artifactや台帳を書き出さない。

安全性の根拠は、実際に増加し得るdeny trapの試行件数・mock呼出記録と、`require.main` のsentinel・実moduleを渡さない入口制限に分ける。前段prototypeの `actualGhOrChildProcess` / `notifyOrMainCalls` などには初期値0の宣言counterがあり、その0を直接計測値とは扱わない。今回のportable検査では宣言だけのcounterを除き、未承認のfetch/store/fs/require/GH要求・入口のconsole出力・環境値・timerへの各試行だけを増加可能なtrapで検査する。実main/notifyや実ghを検査のために動かしたものではない。

既存の `Check purchase import` CIは、依存する精算API・core・health sourceと本監査scriptをPRのpath条件に含め、既存3検査に本検査を追加する。health sourceだけが変わる場合も、この境界の期待を照合する。既存job・checkout・Node設定・権限を保持する。

1つの人工race `20990101-01-1`・人工券・人工100円を使い、払戻nullと正常1200の2入力を比較する。2099年の固定時計とrun IDはfixtureであり、検査実行時刻・実レース・実GitHub runの証拠ではない。

- nullではHTTP 200 / `ok:true` / `updatedPurchases:1`、summaryはpending1・settled0。正常値では同じHTTP/ok/updated件数でもpending0・settled1となる。pending時のstake等が0でも、保存購入額が0になった意味ではない。集計対象外の状態である。
- 同じ人工GH metadataを与えたhealthは双方とも12行・「異常なし」で完全一致し、購入/精算の行は0。各回13呼出・合計39呼出のGH照会はすべてmockで、購入API/KV/精算workflowへの照会は0。
- 追加の対照として監視対象の結果収集workflowだけを2連続failureへ変えると、その1行が異常になる。レポートが常に同じになるstubで検査を代用していない。
- 入力の元券・金額、検査対象sourceのbytesは不変。既存の金額式・集計式・通知・認証・保存先・workflow判定を変更しない。

この検査の成功は、未接続の境界を再現できたことを示す。購入欠測が検知されない状態を望ましい永続仕様、SLA、精算完了の定義として固定しない。今後正式なhealth入力が追加された場合は、同じ契約資料と境界検査の期待を更新し、既存の異常検出対照を保持する。

## 公開可否と未確認

購入の保存先は既存KVの非公開データであり、公開の `data/predictions` / `data/results` やモデル成績と同一ではない。今回扱った券・金額・token・metadataはすべて人工値。実購入原本、API実応答、実行ログに含まれる実購入集計を公開fixture・PR・health通知へ転載しない。

実台帳へのアクセス、実精算件数/金額、当日の公式結果の鮮度、実workflowの成功、定時health通知、公開サイトの動作、Claudeの受領・実行は未確認。人工金額やモデル収支を実購入損益として報告しない。欠測0件や未確定0件と推測していない。

## 未接続部分と次の担当

PR #1463/#1459は同じ `scripts/daily-health-check.cjs` とそのtestに未マージ差分を持ち、相手チームの現在の編集担当・編集終了・Auto-fix終了は未確認である。競合所有者が不明のため、今回その2ファイルを編集しない。既存の社員・担当を置き換えず、催促、bot mention、新しいCloud起動、通知・定期勤務を追加しない。

カイが同じIssue/PRで既存担当の返却を確認し、安全に公開可能な既存receipt・取得時刻・母数の入力が存在するかを1経路だけ照合する。未取得の実台帳や会計情報を公開healthへ直接接続せず、入力契約と所有者が確認できた範囲の必要差分だけを次工程にする。新しい欠測閾値・監視・cron・有料APIはこの監査から追加しない。
