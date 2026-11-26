# note自動化：現在地と公開前監査

## 2026-09-29 通常・イン逃げ・万舟の別記事掲載

ユーザー承認により、通常予想・独立監視のイン逃げ・独立監視の万舟は別記事・別表紙・日次一覧の別区分にする。監視原稿の文章・買い目を保持する。実写風表紙、既存監視タスクから原本への受け渡し、種類別予約と旧予約の保護は [note-article-series.md](note-article-series.md) を参照。実レースの公開成功はreceiptと公開ページを確認するまで未確認として扱う。

## 2026-09-23 note買い目の表示

ユーザー指定により新規原稿・未投稿原稿の公開表示は `formation-v2`。同一区分の買い目を元の集合と完全一致するフォーメーションへまとめ、オッズ・括弧付き補足・参考券の個別内訳を本文に出さない。区分は見出しにする。保存予想の買い目・順序・オッズ、元bundleは保持する。監査は展開後の実戦厳選集合と点数、メタデータの順序・オッズを独立した保存予想と照合する。締切・300円・有料境界・購入見送り表示は維持。旧形式監査と公開済み記事は変更しない。この表示方針は過去のオッズ表示指示に優先する。

## 2026-09-23 初回の実レース公開と公開後照合

- 三国2Rを2026-09-23 08:55:54 JSTに300円で公開。URL: https://note.com/great_robin3243/n/nc97383960b4b 。締切08:58より前。未ログインの実ページでタイトル、time datetime、有料境界、300円、無料部分に買い目が出ないことを確認した。
- 収集run 35799428047 → 実行時handoff → transport run 35799675611。投稿クリックは23:55:51 UTC、noteの公開日時は23:55:54 UTC。記事一覧では公開中だが、transportは完了画面からURLを取得できず `publication_result_unknown_review_required`。このrunの `note-published` receiptは未保存であり、自動記録成功とは扱わない。
- 完了画面でURLが見つからない場合は、同じ認証の別タブで既存 `/notes` 一覧を読み、編集時の記事IDと一致する公開URLだけを取得する。その後の未ログイン確認（タイトル・価格・有料境界・新しい公開日時）は省略しない。リストにあるだけでは公開成功としない。
- 投稿クリック再試行、予約削除、期限切れ再投稿はしない。URLが見つからない、別記事、下書きpreview、ログイン要求、公開検証失敗は従来どおり停止する。

更新基準: 2026-09-14 / latest main

## 展示後投稿・最大24点候補の成績（ユーザー承認）

- 全レース対象を維持し、公式展示タイムと艇番に対応したスタート展示が6艇分揃ってから最新入力で予想を作る。展示待ちは次の収集で再確認し、点数やV2充足率の厳選条件は戻さない。
- 展示入力と取得時刻をimmutable bundleに保存する。公開直前も展示の証拠と締切を検査し、展示前の旧bundleを投稿しない。実戦厳選の買い目・順序・点数は維持する。
- 通常の最大24点は既存 `createDisplayCandidates` の表示候補を別に保存し、公式結果と照合する。候補が24点未満なら実点数、1点100円均等購入で計算する。同じ対象レースの実戦厳選は別行とし、既存の実購入成績を上書きしない。
- 的中率は的中レース/照合済みレース、回収率は公式払戻合計/購入想定額。レース単位の単純平均は使わない。重複収集は締切前の最新1件、未確定・払戻欠測は分母に入れず、返還・不成立も別扱いとする。
- 既存保存予想は保存された候補プールから同じ最大24点表示規則で再集計する。結果を使って過去の買い目を作り直さない。新規note原稿は保存したcandidate24Ticketsを使う。画面の「最大24点候補の成績」で別表示し、公式結果収集完了後に専用workflowで更新する。

## 2026-09-14 全レース予想・自動投稿への変更

ユーザーが全レースの予想とnote自動投稿を明示承認。この節は過去の厳選対象条件に優先する。

- note専用collectorは全開催場の公式1〜12R予定を読み、当日の締切前レースを対象にする。最高1R・60点以上・V2完全データという対象の絞り込みを行わない。既存の展開優先エンジンと買い目順は維持する。
- `all-races-v1` 原稿は本命艇72点未満・データ品質「低」を一律の販売停止理由にしない。取得済み情報による参考予想であることを無料部分へ明記する。オッズ不明は同じ買い目に「オッズ未取得」と表示し、値を捏造しない。旧厳選原稿の監査はそのまま残す。
- 注目開催は取得済みのSG/PG1/G1/G2情報、場の逃げ・万舟傾向は利用可能な公式履歴と標本数を根拠に短く表示する。履歴数字から買い目を変更しない。
- 実際に取得できない出走表、艇番不整合、生成できない買い目、本文との矛盾、締切不明・締切余裕120秒以下は具体的な理由を記録する。「条件をなくす」をデータや買い目の捏造、締切後販売の許可と解釈しない。
- 全レースの原稿をimmutable bundleへ保存し、独立writerは全ての新しい原稿だけを最新mainへ保存する。過去予想・結果・V2研究台帳は変更しない。
- publisherは締切順に複数記事を処理する。1実行6分/最大8記事で区切り、未予約の有効原稿が残れば同じworkflowを続行する。各記事で原子的予約、300円、元原稿監査、公開URL・日時の確認を行う。対象なしのskipを公開成功と扱わない。

## 2026-09-14 結果処理から独立した原稿収集

- `live-note.yml` がJST 07:00〜22:55の5分間隔で既存collectorの `--note-only` を実行する。GitHubの起動遅延はあり得るが、結果収集・校正の共有キューには入らない。
- 同じ予想エンジン・V2選定・公式オッズ補完・原稿監査を使う。日次予想、結果、校正、可変のMarkdownは保存せず、immutableな `data/note-drafts` だけを保存する。通常collectorと結果・校正の共有writerは維持する。
- 独立writerは変更パスを検査し、原稿だけのコミットを最新mainへrebaseしてfast-forward pushする。競合は停止し、push競争は最大3回。締切を再検査して既存publisherへ渡す。force pushしない。
- 通常collectorの解析前先行保存は、監査済み原稿1件だけを最新mainから作る一時的なsparse worktreeへ同一SHA256でコピーし、同じsource-only検査・最大3回の再保存を使う。収集中の予想・統計・index・HEADを変更せず、保存後も締切を再検査してからpublisherを1回だけdispatchする。応答不明時は再送しない。`NOTE_EARLY_SOURCE_SAVED` は原稿保存の証拠であり、公開成功は別途receiptと公開ページで確認する。
- 投稿は監査合格・当日・締切余裕120秒超・未予約の対象がある時だけ。原子的な予約により通常collectorとの二重投稿を防ぐ。5分間隔は収集予定であり、投稿時刻の保証ではない。対象なしのskipと実際の公開成功を区別する。

## 2026-09-14 自動投稿の有効化

ユーザーの「自動投稿にしたい」という明示依頼により、従来の最終公開無効方針を更新する。この節を以下の過去記録より優先する。

- mainのhandoff生成成功後、保存済みBrowser Use profileで `publish` を自動実行する。関連実装のmain反映でも開始する。手動auth/draftは残す。
- `latest.json` の候補を順に調べ、保存bundleのパス・SHA256・レース識別を照合する。簡潔版の表示だけを適用し、保存予想・買い目・オッズ・元bundleは書き換えない。
- 実時計で公開前監査を再実行し、JST当日・締切余裕120秒超・監査合格・未予約の候補だけを使う。古い先頭候補で後続を妨げず、失格理由を記録する。監査の `canPublish` をtrueへ変えず、検証済みの実行時handoffを別途作る。
- 原子的なレース予約を取得後、本文・価格300円・有料境界を設定し、最終クリック直前に元原稿との一致と締切を再確認する。公開クリックは1回。結果不明時も予約を消さず再投稿を止める。
- 公開記事IDが編集記事IDと一致するURLを取得し、ログインなしの画面でタイトル・有料境界・300円・公開日時を確認する。成功は `note-published/<race hash>` タグの `receipt.json` とActionsログにURL・日時・元原稿SHAを記録する。
- 対象なしのskipは投稿成功ではない。初回の実レース無人公開は実行ログと公開URLで別途確認する。テスト下書き「動作確認用・公開しない」は公開しない。



## 2026-09-14 原稿の簡潔化

新規原稿は `concise-v1` 形式。買い目・区分・順序・オッズを保持し、展開説明は1〜2文にする。6艇評価の長文と買い目ごとの重複説明は本文へ出さず、6艇の識別情報は原稿メタデータで検査する。締切、無料漏れ、買い目・オッズ照合、公開停止の検査は維持する。旧形式の保存原稿と監査は保持し、アプリでは別の簡潔版を表示・コピーする。生成時監査は元原稿の結果であり、整形後の公開許可ではない。

## 2026-09-13 Browser Use接続の確認済み現在地

同日、本人が販売者情報を登録後、Workの非公開テスト下書き「動作確認用・公開しない」（n9bed34c034d9）で本文保存、価格300円、無料文と有料文の間の選択済み境界を実画面確認した。価格欄は input#price、有料切替は完全一致で指定する。境界は有料先頭段落の全文一致が一意であること、直前のwidget、選択後のaria-pressedを検証する。共通祖先内の最初のボタンや40文字の部分一致を使わない。これはWorkでの実サイト確認であり、Actionsのdraft無人成功や公開の証明ではない。投稿ボタンは未操作。再ログイン・本人情報再登録を新たな失敗の証拠なしに要求しない。

この節を以下の旧storageState接続記録より優先する。PR #945で認証経路をBrowser Use保存profileへ変更済み。GitHub Secretsは `BROWSER_USE_API_KEY` と `BROWSER_USE_PROFILE_ID`。旧 `NOTE_STATE_JSON_BASE64` の登録、Cookie抽出、本人ログインのやり直しを要求しない。

ユーザーがiPhoneで両Secretを登録し、mainのauth実行34760871901（2026-09-13 13:50 UTC）で `NOTE_UI_PROFILE_LOADED=true`、`NOTE_UI_EDITOR_READY=true` を確認した。GitHub Actionsから保存profileを再利用してnote編集画面へ到達した証拠である。本文入力・300円・有料境界・公開は未確認/未実行。

次は実時計で有効な既存handoffだけを使ってdraftを検証する。期限切れなら停止し、日時やcanPublishを書き換えて検証を通さない。最終公開は未実行方針を維持する。新しい認証失敗の証拠がない限り本人操作を再要求しない。

### 原稿生成後の自動下書き

原稿生成workflow `Build note publish handoff` がmainで成功すると、note transportが自動でdraftを開始する。実行時は最新mainのhandoffを読み、期限切れ・停止理由付き・既存のレース予約ありの場合はブラウザ起動前に見送る。読み取り失敗は停止する。事前確認後も原子的な予約と実時計ゲートを再検査する。完了済みの収集・原稿生成は作り直さず、手動のauthを毎回要求しない。自動開始の設定と実際の下書き成功を区別し、Actions Summaryのskipを成功投稿と扱わない。最終公開は無効のまま。

- 起動元は同じリポジトリのmainで成功したhandoff workflowに限定する。checkoutはmainに固定し、外部artifactや起動元ブランチのコードを読み込まない。
- Browser UseのSecretは接続検査と実際のtransportステップだけに渡す。対象がなければPlaywrightのインストールも行わない。
- 既存予約はGETで照合して見送り理由をSummaryへ記録する。予約の解除・削除はしない。確認後の競合は従来の原子的予約で停止する。
- 手動のauth/draftはmainのみ利用可能。予約に記録するSHAは実際にcheckoutしたmainのものを使う。
- workflow_runで原稿生成の完了を受ける仕組みは[GitHub公式仕様](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)に従う。原稿生成側のコード・トリガーは変更しない。

### 下書きの二重作成防止

- workflowは同時実行を直列化し、実行中の処理を取り消さない。
- draft開始前に正規化したraceKeyのSHA-256をキーとして、GitHubの `refs/tags/note-draft-claim/<hash>` を原子的に作成する。本文変更や再実行でも同じレースは再取得できない。authは予約しない。
- 予約にはActionsの短命な `github.token` とcontents:writeを使う。新しい本人Secretは不要。送信先は対象リポジトリに固定し、記録はキーと実行コードのSHAだけで認証情報や本文を含まない。
- 予約の取得失敗・結果不明・途中失敗は停止する。予約は削除せず、再実行も止める。これは成功記録ではなく、二重作成を防ぐ試行記録。
- 復旧時は該当runとnote上の下書きを照合し、既存下書きの再利用方針を決めてから別途対応する。自動解除・自動削除・強制再実行は提供しない。
- 予約導入前の手動下書きや他の投稿経路には適用されない。最終公開の重複防止と公開URL確認は引き続き未完成。

## 現在の運用状態

この文書は過去の実験経路ではなく、現在のmainから作業を再開するための基準を示す。

完成済み:

- 自動予想収集
- 公式結果収集
- GitHub Actionsによる予想収集・結果収集の異常監視とIssue通知/復旧Close
- 保存予想からのnote原稿生成と公開前監査
- `data/note-publish/latest.json` の自動生成
- `data/note-publish/latest.md` の互換handoff生成
- `data/note-publish/iphone.json` v3の生成
- `iphone.json.canPublish` によるJST当日レース・締切前のfail-closed判定
- `iphone.json` への `freeText` / `paidText` / 初期価格300円の構造化
- note UI transportのタイトル/本文入力、有料切替、300円設定、有料境界設定（最終公開ボタンは未接続）
- PR #939で最終transportの認証をPlaywright保存済み`storageState`方式へ一本化

現在の認証未接続点（iPhoneだけの初回設定を含め未完成）:

- 有効なPlaywright `storageState`を安全に作成・更新し、GitHub Actions Secret `NOTE_STATE_JSON_BASE64`へ登録する接続が未完成。Secretを受け取るコードがあるだけで、iPhoneから初回設定できるとは扱わない。
- 2026-09-13の実行確認ではこのSecretは未設定で、`note_state_missing`としてfail-closedした
- Secret/state本体をリポジトリ、handoff、artifact、Actionsログへ保存しない

その後の未完了:

- 保存済みstateで実サイトeditor到達確認
- 公開しない下書きで300円・有料境界の実サイト確認
- 本番`canPublish === true`レースで公開直前まで確認
- 重複投稿防止と最終公開接続
- 最終transport成立後の旧実験経路・smoke/debug整理

廃止/不採用:

- TinyFishをnoteログイン・投稿経路として使わない。Profile/Vaultを含め再試行しない。
- Browserbaseを現在のnote投稿経路として使わない。停止済みsmoke/live-view/Contextを再有効化しない。
- GitHub-hosted Chromiumで毎回X OAuthする方式を使わない。2026-09-13にheadless/headed(Xvfb)の両方で`note_editor_session_not_ready_note.com`を実サイト確認済み。追加修正・再試行しない。
- `latest.md` が存在することだけを理由にnote-post-mcpを正式transportとみなさない。PR #926は保存済み`note-state.json`を残る接続点として定義したが、state生成・Secret登録までは完成していなかった。

新しいチャットや開発環境では、まず最新main、この文書、`chappy-note-publish` Skill、直近の関連マージPR、`data/note-publish/` の現物を照合する。過去の実験経路から推測で再開しない。

## iPhoneだけでの本人認証と再発防止

- iPhoneの通常ブラウザ、Workのブラウザ、GitHub ActionsのChromiumは別の認証環境。通常ブラウザへのログインを他の環境の認証成功と扱わない。
- ユーザーへPC、開発者ツール、Cookie抽出、`storageState`の手作成を要求しない。初回設定もiPhoneだけで完結することが要件。
- 本人操作を依頼する前に、入力画面が操作可能であることと、そこでの認証を実際の投稿処理が再利用できることを確認する。認証ファイルが未設定というだけで同じ操作を繰り返し依頼しない。
- WorkでのiPhone本人操作と、同一ブラウザの新しいタブでのnote編集画面到達は確認済み。詳細は末尾の確認結果を参照。GitHubへの認証移送と無人実行は未完了。
- 2026-09-13の照合で共有版と個人版のnote公開スキルに差異を確認。関連変更は両方へ反映し、個人版の保存完了まで別に確認する。作業開始時の入口はルート `AGENTS.md`。
- 手順の文章化は補助。投稿可否・実時計でのJST当日判定・締切・停止理由は `validateDraftGate` が実行時に検査し、本文入力と有料設定の直前にも再検査する。CIで締切境界・日付境界・停止理由付きのケースを実行する。

## handoffの役割

`data/note-publish/latest.json` は、保存済みnote原稿から最新の投稿候補を集約する単一handoff。

`data/note-publish/latest.md` はMarkdownを受け取るtransportとの互換用出力。特定のMCPを正式採用したことを意味しない。

`data/note-publish/iphone.json` はスマホ側/最終transportの受け渡し用。v3ではtitle/body/tags/deadlineAt/noteCreateUrlに加え、`freeText`、`paidText`、`price: 300`、投稿可否 `canPublish`、停止理由 `blockReason` を持つ。`canPublish === true` のときだけ本番投稿処理へ進み、falseなら停止する。

## 認証境界

本番transportは `NOTE_STATE_JSON_BASE64` をbase64 decodeしてPlaywright `storageState`として読み込む。stateが未設定、不正JSON、cookie空の場合は停止する。XのID/パスワードをtransportへ渡して毎回OAuthする方式には戻さない。

認証成功の条件は、保存stateを使ったbrowser contextから `https://editor.note.com/new` へ実際に到達し、HTTPSの最終hostが `editor.note.com` で、タイトル欄・本文欄の表示と編集可能状態を確認できること。単にログインhelperが成功を返したことを認証成功扱いしない。

## `canPublish` を混同しない

公開前監査とiPhone handoffでは同じ名前のフィールドが別の責務を持つ。

| フィールド | 意味 |
| --- | --- |
| `article.publishable` / `note.publishable` | 既存の下書き生成条件を満たすか |
| `note.audit.contentReady` | 保存原稿と保存予想の機械検査を通過したか |
| `note.audit.status` | `ready_for_review`、`blocked`、`audit_error` |
| `note.audit.canPublish` | 監査レイヤーでは保存時点の検査を最終公開許可へ昇格させないためfalse |
| `note.audit.automaticPublicationEnabled` | 監査レイヤー単独では自動公開を許可しない |
| `data/note-publish/iphone.json.canPublish` | JST当日レースかつ締切前を確認した、最終transport用の運用ゲート |

`note.audit.canPublish` をtrueに変更してiPhone側へ合わせてはいけない。逆に、古い監査文書の「常にfalse」を理由に `iphone.json.canPublish` を無効化してはいけない。

## 公開前監査の不変条件

`scripts/collect-predictions.js` は選定済みレコードの `note.audit` に監査結果を追加する。既存の `note.publishable` は下書き生成条件であり、最終公開許可ではない。監査失敗時も予想と下書きの保存自体は継続し、監査を `audit_error` として最終投稿を止める。

過去JSON/Markdownを移行・再生成して検査を通したことにしない。保存された予想・原稿・比較用買い目を使う。予想の優先順は 展開 → コース → ST/スリット → 展示/足 → 残し/拾い → 当地/水面 → 技量 → モーター。オッズ未取得を理由に買い目を削除・差し替えない。

監査はレース表示、タイムゾーン付き締切、必要な締切余裕、無料/有料境界マーカー、全文合成、具体的な3連単の無料漏れ、6艇評価、厳選の順序・点数・オッズ、保存予想との整合を確認する。通常予想と参考/万舟台帳を混ぜない。

手動の読み取り検査:

```sh
node scripts/note-publication-audit.js --input audit-payload.json
```

保存bundleをそのまま再検査する場合:

```sh
node scripts/note-publication-audit.js --input data/note-drafts/YYYYMMDD/レースキー-SHA256.json
```

通常の再検査は実時計を使う。過去時点の再現テストだけ `--now` を明示する。保存時の合格判定を現在の公開許可として再利用しない。

## 最終投稿transportのルール

1. 完成済みの予想収集、結果収集、監視、原稿生成、handoffを作り直さない。
2. TinyFish、Browserbase、fresh X OAuthへ戻らない。
3. `NOTE_STATE_JSON_BASE64`はSecretとしてのみ扱い、state/Cookieをリポジトリやログへ出さない。
4. `iphone.json.canPublish === true` を必要条件とし、`blockReason` がある場合は停止する。テストでも本番gateをバイパスしない。
5. title/freeText/paidTextは既存handoffを使い、最終投稿側で予想や買い目を再生成・再解釈しない。
6. 初期価格は300円固定。300〜500円の変動価格は販売が軌道に乗った後の別段階とし、今は混ぜない。
7. 実サイトで公開状態・URL・日時を確認するまでは投稿成功と記録しない。
8. 旧TinyFish/Browserbase/X OAuth等のコード整理は、最終transport成立後に行う。

## 共有Skill

同じSkillを `.agents/skills/` と `.claude/skills/` に置き、`scripts/check-note-skills.js` で一致を確認する。

| Skill | 範囲 |
| --- | --- |
| `chappy-boatrace-dev` | 最新mainを基準に既存機能と未接続部分を区別して開発を継続 |
| `chappy-race-select` | 現行V2選定と保存根拠の確認 |
| `chappy-note-generate` | 保存予想を使った既存原稿生成 |
| `chappy-note-audit` | 公開前の読み取り検査 |
| `chappy-note-publish` | 現在地を固定し、既存handoffから最終transportだけを進める |
| `chappy-note-settle` | 公式結果と保存予想の照合 |

## 検証

```sh
node scripts/test-note-publication-audit.js
node scripts/test-note-draft-bundle.js
node scripts/test-saved-note-draft.js
node scripts/check-note-skills.js
node scripts/test-note-copy-cleanup.js
node scripts/test-note-karatsu-regression.js
node scripts/test-theory-integration.js
node scripts/check-charter.js
```

この文書を更新しても予想ロジック、買い目、UI、収集本体、既存watchdog、handoff生成ロジックは変更しない。

## 2026-09-13 Work本人認証の確認結果

- ユーザーが正規の本人認証画面でGoogleを選択し、その後の本人操作でnoteへログインできた。認証要求の `user_took_over` は失敗と扱わず、本人操作後のnote画面で成功を確認した。
- 同じWorkブラウザの新しいタブから `https://note.com/notes/new` を開き、`editor.note.com` の記事編集画面、記事タイトル欄、本文欄、下書き保存・公開に進むボタンを確認した。本文入力・価格設定・有料境界・公開は未実行。
- Work内の同一ブラウザで認証を再利用できた証拠であり、ブラウザ再作成後の永続性やGitHub Actionsでの無人実行を証明しない。
- 現在公開されているWorkブラウザAPI/機能にはstorageState/Cookieの安全な書き出し・GitHub Secretへの移送機能がない。GitHub接続ツールにもSecret登録機能はない。この経路は本人認証の再試行で解消しない。未公開API、ブラウザ内部ファイル、Cookieの画面出力で迂回しない。
- 再開時は既存Workブラウザのログイン済み画面を先に確認し、認証が失われた証拠がない限り再ログインを依頼しない。GitHub向けの初回登録を進めるには、iPhoneから本人操作でき、認証を無人実行側へ安全に渡す正式機能のある実行環境が必要。採用済みと扱わず、既存の不採用経路へ戻らない。





## 2026-09-23 表紙・タイトル・購入後表示

購入済み参考写真を確認し、ユーザーが表紙と本文の両方の改善を承認。

- `formation-v3` は日付・開催場・R・公式締切をタイトルに表示。無料文はレース識別と取得済み情報の説明を中心に短縮。
- 有料冒頭は「買い目」、フォーメーション、実点数。重複する最大24点候補の一覧、内部分類名、長い展開説明、オッズ、括弧補足を掲載しない。最大24点候補の保存・成績集計は継続する。
- 連続券の集合と完全一致する範囲で圧縮する。2〜3行へ無理に揃えず、券の追加・削除や予想の変更をしない。実戦厳選と参考・万舟は別会計のまま。元の順序・オッズ・買い目は保存データと独立baselineで照合する。
- 旧bundleは公開用コピーのみ整形。詳細版・formation-v2の旧監査を維持。後からledgerが付加した参考欄も再整形する。購入見送りの表示、300円、展示、締切余裕120秒、原子的予約、最終公開照合は維持。
- オリジナル表紙 `assets/note/chappy-cover.jpg` を自動投稿へ追加。先に素材を検証し、本文入力後に画像追加→アップロード→サイズ確認の保存を行い、eyecatchの読み込みまで確認してから有料設定へ進む。失敗時に公開しない。既存Browser Use profileを使い、認証方式は変更しない。
- Workの非公開テスト下書き `na8a6aa107f51` で表紙表示と新本文の保存を確認。過去の保存原稿を用いた表示確認であり、レース記事の新形式公開成功ではない。自動投稿での表紙保存・公開は別途実行結果で確認する。


## 2026-09-23 本命・押さえ・万舟のオールレンジ掲載

ユーザーが表紙・本文とも簡素すぎると指摘し、本命・押さえ・万舟の全区分掲載を指定。この方針は前節の実戦厳選中心の表示に優先する。

- `formation-v4` は保存済み `mainSheet.tickets / coverTickets / flowTickets` と `manshuSheet.tickets` の全件を区分別に掲載。信頼度と波乱度の比較で片側を隠さず、24点への打切りもしない。区分内の同一券だけを重複除去し、元の集合と一致するフォーメーションへまとめる。
- 本命・押さえ・フォーメーション・万舟の見出し、保存された短い狙い、区分ごとの実点数を表示。実戦厳選と独立参考台帳は別枠を保つ。オッズ、括弧補足、個別内訳は戻さない。
- 新規原稿は生成済み予想のプールを渡し、旧bundleの公開コピーは `compactArticle(bundle.article, bundle.record.prediction)` で整形。予想エンジンを再実行せず、元bundleや結果・買い目は書き換えない。空の区分は保存済み買い目なしと表示する。
- 監査は各区分の本文・点数・メタデータを保存プールと独立に全件照合。実戦厳選の独立baseline、締切、300円、有料境界、購入見送り表示も維持する。万舟プールと別会計の参考台帳を混ぜない。
- 表紙を金・青・赤の明るいオリジナル画像へ差し替え、「本命・押さえ・万舟」を表示。画像アップロードの既存経路を再利用する。

## 2026-09-23 採用した手描き表紙

ユーザー承認は、クリーム色の紙・素朴なボートの手描き絵・赤橙と黄色の華やかな文字・小さなブランド名。旧金色ポスターや一般的な宣伝文句に戻さない。

- 背景素材と同梱の手書き書体で表紙を生成する。船の番号と「表紙サンプル」は本番の共通絵に含めない。
- 表紙の一言は監査済み保存原稿の最有力展開・2着残しから抽出。予想を再生成しない。表現を認識できない場合は保存本命または中立文へ戻し、根拠のない足色・自信度・的中保証を加えない。購入見送りは表紙にも表示する。
- source付き公開handoffは元bundle照合後に描画。手動旧draftはその本文にある展開だけを使う。既存ブラウザの一時的な別contextで同梱素材だけを描画し、認証済みcontextを変更しない。描画失敗・文字あふれは投稿停止。既存の画像アップロードと締切・元原稿・価格・予約ゲートを維持。
- 書体はGoogle FontsのYomogiを必要文字へsubsetしたもの。assets/note/OFL-Yomogi.txtにライセンスを同梱。素材生成に使った画像ツールを毎投稿で呼び出さず、追加の有料APIを使わない。


## 無料の固定案内・日次一覧（2026-09-28ユーザー承認）

ユーザーの「自動で全部完結させたい」により、config/note-marketing.json の2記事の無料公開・固定案内・日次更新を承認済み。レース予想の無料化や無料サンプル追加は含まない。

- Update note marketing は予想投稿workflow成功後と15分ごとの予定で起動し、同じ note-ui-transport concurrency と保存済み Browser Use profile を再利用する。GitHub schedule/queueの遅延はあり得る。
- scripts/update-note-marketing.js は許可された2つの既存記事IDだけを更新する。レース予想用300円監査とは分離し、無料設定・記事同一性・匿名公開本文全行・リンク先を照合する。新規記事を毎回作らない。
- 日次一覧は note-published の公開成功receiptと元保存原稿SHAを照合し、当日分を締切順に掲載する。下書き・失敗・未検証URLは掲載しない。日付は日本時間で切り替える。
- 前回の確認済み本文hashと異なる手編集、非公開化、有料化、認証切れでは停止する。投稿ボタン連打や再作成で回避しない。更新済み本文なら同じIDを読み直して復旧する。
- 検証済み状態は note-marketing-state ブランチへ保存し、日次更新でmainやPagesを更新しない。通常予想の公開用コピーには無料部分に案内・一覧へのリンクだけを追加する。保存原稿、買い目、有料本文、独立監視原稿は維持する。
- 検証: node --test scripts/note-marketing.test.js と node scripts/note-linked-body.test.js（Playwright Chromium）。本番完了はworkflow成功と匿名公開照合のログで判断する。

## 的中報告のnote・X・LINE展開（2026-09-29ユーザー依頼）

公開receiptとその保存原本の実戦厳選買い目を既存の公式結果に照合し、無料の日次一覧へ種類別の全成績を載せる。Xは的中速報、LINEは日次まとめの原稿を同じ状態ブランチに用意する。X・LINEの配信先と認証は未確認で、原稿の生成を送信完了とは呼ばない。接続の残作業と集計条件は `docs/note-hit-reporting.md` を参照。


## 2026-10-04 承認済み3種類の表紙へ差し替え

ユーザーがこの日に作成した小さめのロゴ・キャラクター付き表紙3枚を採用し、全差し替えを依頼。過去の実写風／共通手描き背景の指定より、この表紙指定を優先する。

- normal → `assets/note/chappy-normal-cover.jpg`（通常予想）、escape → `assets/note/chappy-escape-cover.jpg`（本命予想）、manshu → `assets/note/chappy-manshu-cover.jpg`（万舟予想）。escapeの原本・独立監視区分・記事タイトルは維持し、表紙だけ本命用を使う。
- 保存原本で確定したarticleSeriesから選択し、通常予想の本命艇や本文の「万舟」出現で分類し直さない。ブランド名・説明入りの完成画像へ旧巨大見出しを重ねず、日付・場・R・締切は左下の小さい帯へ描画する。旧手動下書きも通常用画像と小さい説明帯を使う。
- 画像は承認済みPNGをデザイン変更なしでJPEG変換したもの。投稿ごとの画像生成APIは使わない。公開前監査・元原稿・価格・有料境界・予約を変更しない。
- 既存記事の表紙変更は今回の依頼に含まれるが、公開済み本文・買い目・価格・公開日時は変更しない。コードのmain反映と既存記事の公開画面での差し替え確認は別に報告する。


## 2026-10-04 承認済み200円試行

新規公開する通常AI・独立本命（escape）・万舟の3種類は各200円で試行する。過去の300円固定指定より優先。価格正本は `scripts/note-pricing.js`。handoff・投稿直前ゲート・匿名公開検証は200円を必須とし、過去の300円receiptは保持して集計・予約照合できるようにする。公開済み記事の価格や購入履歴を変更しない。案内では新規200円と過去記事の公開時価格を区別する。試行開始証拠は最初の200円公開成功であり、main反映だけでは開始済みとしない。継続購入の評価は `docs/note-price-trial.md` を参照し、同日の複数購入と別日の再購入を分ける。販売データ取得・自動集計は未確認。


## 2026-10-04 無料の展開説明・有料の重複なし買い目

最新のユーザー承認により、新規公開用コピーは `scripts/note-readable-article.js` の readable-v1 を使用。通常の公開名称は「AI展開予想」。内部 articleSeries=normal、原本・既存公開記事・予約キー・実戦厳選の定義は維持する。

- 元原稿の従来監査に合格してから表示を整える。独立監視の元原文照合を先に行い、通常AI生成器を通さない。原本は書き換えず、保存済みの説明を無料部分へ移す。具体的な3連単を含む説明文は無料部分から除き、その買い目は有料欄に保持する。
- 有料は「中心の買い目」（元の実戦厳選）→「相手を広げるなら」→「別の展開を考えるなら」→「高配当を狙うなら」→独立参考。空欄は省略。全保存プールと参考の和集合を保持し、表示上の同一券は一度だけ出す。参考の元台帳は別集計のまま。
- 表示集合・重複・有料境界・無料漏れを追加検査し、中心の原本順序とオッズは変更しない。各欄の実点数、累計点数、1点100円の場合の金額を示す。中心1〜7点の公開ゲート、200円、展示、実時計の締切120秒超、原子的予約、匿名公開検証を維持する。
- 的中報告は中心の保存買い目だけで判定し、追加候補・参考の的中と混ぜない。noteは既存全成績一覧、Xは既存Buffer経路を使用。2026-10-03津11R・12RはBuffer sent確認済み、津11Rは2026-10-04にX公開画面でも確認。200円初回は2026-10-04下関6R 17:36 JST、続く7Rも公開receipt確認済み。継続購入の自動取得は未接続。
- normal表紙は同じデザインの「AI展開予想」版へ更新。既存記事の本文・価格・買い目は書き換えない。過去記事の表紙差し替えと新規投稿用素材の更新は別に確認する。


## 2026-10-04 買い目表示の簡潔化（追加承認）

新規公開コピーの有料欄は、見出し → 矢印区切りのフォーメーション（例：1 → 2・3 → 4・5）と点数 → 短い説明の順にする。個別券を重ねて表示せず、金額の目安は末尾に1回だけ置く。追加欄はその欄の点数と累計を示す。同じ欄の買い目は並びが離れていてもまとめ、1〜3着の軸を統合したフォーメーションの展開集合が元の集合と完全一致する場合だけ採用する。表示内の並べ替えは認めるが、保存原本の優先順・券集合・オッズは保持する。中心・追加・参考の欄をまたいで統合しない。買い目・原本・オッズ・成績定義・既存公開記事は変更しない。


## 2026-10-05 note・X連携改善（ユーザー承認）

- 締切前の新着告知を的中報告より先に処理する。通常は1時間間隔だが、次の通常枠まで待つと締切まで120秒以下になる対象がある場合は、前回から5分以上で繰り上げる。1日8回、直近24時間80 API予約、投稿直前の締切再確認、永久claimは維持する。既存スケジュールだけを使い、実行間隔による取り逃しが完全になくなるとは説明しない。
- noteの公式X案内は `https://x.com/chappy_boat_ai`。古いログイン連携先のプロフィール表示と自動メンションはオフにし、ログイン連携自体は保持する。プロフィール本文にクリックできる公式Xリンクを掲載済み。
- 正しいレースIDのレース前未確定結果は `pending/official_result_stale` とする。確定・不成立を締切前の確認時刻で受け入れない。公開receiptと保存原本が一致し、締切15分後もpendingのレースだけ、既存 `api/result.js` で最大12レース/回、同レース20分以上空けて補完する。結果・試行時刻は `note-marketing-state` に保存し、当日・前日分だけ保持する。研究台帳や元予想は更新しない。不一致、返還、同着はreviewのまま。
- 効果測定は `docs/note-price-trial.md` の手順を使う。X送信、note閲覧、購入、別日再購入を分ける。非公開の売上・購入者データを公開リポジトリやActionsログへ入れない。販売CSVの取得にnoteのパスワード再確認が必要な場合、未取得を0件に置き換えない。


## 2026-10-05 Workを使わない監視とChat原稿の受け渡し

- Workの定期監視は停止する。GitHubの既存収集・結果照合・検証・公開・マーケティング処理を継続し、Chatでは必要時に保存結果だけを確認する。定期タスクや有料AI APIを追加しない。
- 独立本命（escape）・万舟（manshu）の新規原稿は当面、ユーザーがChatで作成を依頼した時に、当日の公式出走表・展示を確認して作る。Chatを開いていない間の無人作成は未接続。通常AIの本命・万舟欄を流用しない。
- 展開→コース→ST/スリット→展示/足→残し/拾い→当地/水面→技量→モーターの順で判断する。展示未確認・公式6艇進入/ST不足・締切余裕不足なら公開しない。取得失敗を該当なしと混同せず、買い目や根拠を補作しない。
- 完成原稿は `docs/note-article-series.md` の `independent-monitor-note-v1`、公式原文SHA、実取得・確定時刻、6艇評価、同一の買い目を保持し、`save-independent-monitor-note.js` で検証する。成功した出力だけ同一SHAの原本として既存mainの `data/note-drafts` へ新規保存する。原本の存在確認・応答不明時の同一path読み戻し・種類別claim保護を維持する。
- 新規公開は200円、中心1〜7点、展示後、最終クリック直前の締切余裕120秒超。保存原本の監査後にreadable-v1で無料の展開説明・有料の重複なし買い目を表示する。実公開は種類・原本SHA一致のreceiptと公開URLで確認する。Chatに本文を出しただけで公開済みとしない。
- 自動 `publish` に適格な未予約記事がない場合は `no_eligible_unclaimed_article` として終了し、過去の予約を自動探索しない。予約は本文入力前に作るため、予約だけでは公開クリックの証拠にならない。失敗予約を削除・解除して再投稿しない。
- 公開済みだが記録が失われた具体的な証拠がある場合だけ、明示的な `workflow_dispatch` の `recover` で読み取り調査する。このモードは新規投稿・再クリックをしない。記事の同一性・元本文・価格・締切前の公開時刻を確認できなければ未解決として残す。通常公開の直後に同じ記事IDで行うURL回復は維持する。
- 後続の独立ルール自動化は別の検証工程。ルールを固定し、締切前保存・同条件比較の証拠を得るまでは無人作成済み・本番採用済みと扱わない。


## 2026-10-06 独立候補の無人研究

`docs/independent-autonomous-candidate.md` を参照。既存live-noteが通常AI評価前の公式解析データから、限定した展示優位仮説を無人生成し、締切前artifact確認後だけ不変保存する。既存日次auditが公式結果を照合する。Chat判断の移植や合意済み8段階の完全再現ではない。人の役割評価による旧比較とは別方式・別コホート。通常記事の公開を先行し、新cron・Work定期タスク・有料APIを作らない。採用gate未登録、usableForPrediction=false、automaticApplication=falseを維持し、研究候補を有料記事・コロがしへ流さない。実レース未取得や0件を自動予想の運用完成と扱わない。

### 手編集ガードの安全な原因確認

`marketing_manual_change_review_required` は上書きせず停止する。`NOTE_MARKETING_EDIT_REVIEW` は対象記事ID、公開面／編集面、本文hash、最初の相違行番号、末尾等の空白を除いた場合の既知hash一致候補だけを記録する。本文、未知の下書き、認証情報はログへ出さない。前回本文は保存済みhashと一致して再構成できた場合だけ比較する。候補の表示は編集許可ではなく、手編集の意図と実内容を確認するまでhashの更新や比較の緩和を行わない。

### 公開後の確認失敗からの復旧

2026-10-06のrun `37401451904` は一覧更新の1回の送信後、匿名ページ取得に失敗し、確認済み状態の保存前に終了した。次の実行では生成本文が進んだため、前回hashにも新本文にも一致しない中断更新を手編集として停止していた。

今後は公開面と編集面の既知本文照合後、本文を入力する前に `pendingUpdates` の更新元hash・更新先hash・許可記事ID・実時計の開始時刻を `note-marketing-state` へCAS保存する。保存失敗時は入力・自動保存・公開へ進まない。最後に確認できた公開本文hashと集計行は保持し、未確認の更新先を確認済みへ昇格させない。

中断後は、同じ記事の確認済みhashを更新元とする保存済み更新先hashに、公開面／編集面の本文が完全一致する場合だけ次の更新へ進める。再試行の予定保存だけで停止しても以前の公開本文・自動保存本文を見失わないよう、同じ更新元に連なる過去の予定hashも保持する。既に最新本文が公開され、全リンクも一致する場合は再送しない。匿名確認後に確認済み状態へ移し、全更新の保存成功時にpendingを除く。未知の追加・別記事・古い更新元・不正な記録は停止し、空白一般の無視や手編集ガード解除はしない。初回導入前の中断を補正する場合は、公開receipt、保存原稿SHA、更新run、公開面・編集面の照合を揃えて個別確認する。


## 2026-10-07 コロがし検証対象の公開証明

新規公開だけ `readable-v3` を使用し、本命・押さえ・流し・万舟の区分は維持したまま、有料末尾に `🔄 コロがし検証対象` を表示する。対象は保存済み `baselinePracticalTickets` と予想・記事の実戦厳選が完全一致した1〜7券であり、公開予想の部分集合として再掲する。新しい買い目・追加購入・独立した成績区分ではない。券・オッズ・原本順序・通常成績の定義は変更しない。

- `scripts/note-korogashi-presentation.cjs` が固定書式を生成する。対象券が通常公開区分の和集合に含まれない、参考だけに含まれる、原本不一致、未知の書式なら停止する。無料部分・無料一覧に具体的な券を出さない。
- 公開receiptの `publishedDisplayProof.modelSubset` に原本SHA256・対象券hash・点数を保持し、有料本文全体のhashとともに検証する。コース初回と次段は公開証明を原本から再構築できた記事だけを使う。登録後も結果照合時に同じ証明と配分券を再確認する。
- `readable-v1` の既存「中心の買い目」は、実際の公開proofまたは検証済み旧publisherコードの証拠から一致を確認できた場合だけ対応する。`readable-v2` には対象欄がなく、同じ点数の本命欄を読み替えない。既公開v1/v2の本文・proof・復元コードは保持し、過去原稿へ後付けしない。
- コロがし対象の再掲は公開4区分の和集合・的中判定・区分別成績へ加算せず、別会計の参考予想にも分類しない。既存の事前artifact登録、無料一覧の匿名確認、双方の締切120秒超、状態の追記専用記録は維持する。
- 10月7日桐生6Rは保存中心6券と公開本命6券が異なるv2の確認例として登録を見送った。修正のテスト成功・main反映と、次の適格記事による実コースの事前登録・掲載・公式照合は別に確認する。実購入・入金・決済処理は含まない。


## 2026-10-11 編集画面readinessの失敗診断

`ensureEditorReady` の最終フィールド検査が `note_editor_fields_not_ready` で停止する場合だけ、既存Actionsログへ `NOTE_UI_EDITOR_READINESS=` の小さいJSONを1行残す。`note-editor-readiness-v1` は固定のlocation分類、タイトル/本文の検出boolean、編集検査の結果、main frameを含むframe件数だけを記録する。

- locationは `editor_https` / `note_https` / `other_https` / `non_https` / `invalid`。URL本体・path・query・fragment・記事IDは出さない。
- `titleEditable` / `bodyEditable` は `not_checked` / `editable` / `not_editable` / `check_failed`。従来の短絡評価で未検査になった状態はfalse扱いしない。検査例外の本文・stackも出さない。
- frame取得に失敗した場合は `frameCountKnown=false` / `frameCount=0`。実測0件と区別する。診断失敗で元の停止理由を変更せず、DOM/本文/属性/画像/Cookie/profile/secretを収集・保存しない。別artifactや保存ファイルを増やさない。
- navigation・1秒待機・タイトルと本文それぞれの既存15秒探索・500ms間隔・selector・検査順・公開gate・期限・価格・永久claimは変更しない。診断のための再navigation・自動retry・本文入力・再公開は行わない。

これは観測不足を補う実装であり、編集画面の障害原因や復旧を証明しない。2026-10-11のrun38128826982はこの診断を持たない旧コードのため、後付けで原因を確定できない。期限切れの桐生8R（20261011-01-8、normal）のclaimは保持し、再実行しない。次に自然発生した同エラーのログで、欠損・編集不可・検査エラー・host遷移を切り分ける。

## 2026-10-12 対象を固定した公開記録の復旧

`Note GitHub UI Transport` の明示的な `recover` は、既存公開URLの証拠がある1記事だけを扱う。`recovery_source_path` にSHA256を含む不変 `data/note-drafts` 原本の正確なpath、`recovery_url` に同じ作者の正確な公開URLを渡す。どちらか不足・不正ならブラウザ起動前に停止する。当日の `latest`、候補順、同名記事一覧から対象を選び直さないため、日付が変わった後も元の保存原本を指定する。

元の永久claimと原本SHA、claim時の公開表示コード指紋を再確認し、保存profileで既存記事の無料・有料全文を厳密照合する。その後、独立した未ログインcontextで同じURL・タイトル・有料境界・200円・無料本文全行・同じ公開日時を検査する。日時は元原稿取得以後かつ締切前でなければならない。認証切れ、別記事への遷移、本文差分、価格／境界の欠落、公開日時の不一致ではreceiptを作らない。

照合済みの場合のみ従来の `note-published/<race hash>` に永久receiptを保存する。新規投稿、再クリック、手編集、claimの解除、公開済み価格や販売状態の変更は行わない。復旧前の本文hash／券hashを、実際の公開全文との照合なしに成功記録へ昇格させない。通常 `publish` のselector、15秒待機、実時計監査は変更していない。コード反映と、対象記事での実復旧成功は別に確認する。

## 2026-10-25 無料部分の注意書き（readable-v5）

本人依頼により、新規公開記事は readable-v5 とし、無料部分の末尾（有料境界の直前）に「※予想は参考情報です。舟券の購入は20歳以上の方が、ご自身の判断と責任でお願いします。」を置く。v4から変わるのは無料部分のこの1段落だけで、有料本文・買い目・価格・有料境界・公開証明（published-ticket-sections）は同じバイトのまま。有料末尾の従来の自己責任文も残す。

v4は `scripts/note-recovery-readable-v4.cjs`（v4当時の renderer と同一バイト）と `note-recovery-presentation.cjs` の HISTORICAL へ固定し、v5以前に作られた claim の復旧は従来どおり v4 で照合する。既存の公開済み記事は変更しない。無料の毎日の一覧と「はじめての方へ」は、過去版の復旧照合が `note-marketing-content.js` と `config/note-marketing.json` の指紋を固定しているため今回は変更しない。X投稿の注意書きは `scripts/note-social-notice.js`（PR #1375）。

## 2026-10-28 新規記事は全部無料（readable-v6、本人承認）

note収益がほぼ無いため、本人が「全部無料にする」を選択。過去の200円・300円指定より優先する。新規公開の通常AI・独立本命（escape）・万舟は readable-v6・価格0円で、有料エリアを作らず買い目まで全文を無料公開する。

- v6はv5の出力から有料境界を外し、前半の「有料部分」の言い回しだけを「この記事の買い目」等へ置き換える。買い目欄（paidText）・券・オッズ・注意書き・公開証明（published-ticket-sections）はv5と同じバイト。前半に買い目・「有料」の語が残れば生成を止める。
- 価格正本は `scripts/note-pricing.js`（`priceForPresentation`：v6は0円、v1〜v5は200円）。投稿直前ゲートは版ごとの価格と一致しない handoff を `price_mismatch` で止める。版を持たない旧iPhone handoff（draft手動用）は無料公開に使えずfail-closed。
- 公開設定では「無料」ラジオが1つだけ選択済みであることを確認し、有料切替・価格・境界は操作しない。ログインなしの公開画面で、本文1つ・「ここから先は」なし・¥ボタンなし・全文一致を確認してからreceipt（price 0、v6証明）を保存する。予約・締切120秒超・展示後・中心1〜7点・クリック1回は従来どおり。
- 過去の200円claimの復旧は従来の価格・境界・本文で照合する。200円時代の `note-pricing.js`・`note-marketing-content.js`・`config/note-marketing.json`・v5 rendererを `note-recovery-pricing-v1.cjs`・`note-recovery-marketing-content-v1.cjs`・`config/note-marketing.recovery-v1.json`・`note-recovery-readable-v5.cjs` へ同一バイトで固定し、HISTORICAL の readable-v5 指紋で検証する。
- 一覧は無料receiptを「｜無料公開」、過去分を「｜公開時価格 N円」で表示。0円receiptはv6証明付きのときだけ、v6証明は0円のときだけ受け付ける。「はじめての方へ」は無料前提の文面へ更新。Xの告知は「買い目まで全部無料で読めます。」とする。締切後は「記事リンクの掲載終了」。
- 公開済みの過去記事の価格・本文は変更しない。main反映だけで無料公開開始とせず、最初の無料公開receiptと匿名画面での全文表示確認を開始証拠とする。

## 2026-11-01 無料記事の説明2行を言い換え（readable-v7、本人承認）

読む人に分かりにくい内部の言葉（「保存済みの実戦厳選」「コロがし検証対象」）を、本人が選んだ言い回しに変える。変えるのは無料部分の2段落だけ。

- 「📊 的中した区分を明記します。／保存済みの実戦厳選の成績は、従来どおり別に集計します。」→「📊 結果は当たりも外れも全部公開し、当たった区分を書きます。」
- 「🔄 コロがし検証対象は、この記事の末尾に掲載します。／保存済みの実戦厳選を示す欄で、…」→「⭐ AIがいちばん自信のある「中心の買い目」は、記事の最後に載せています。上の買い目と同じものです。」

買い目・区分・点数・価格（0円）・記事末尾の「🔄 コロがし検証対象」欄（paidText）・公開証明は v6 と同じバイト。v6 は `scripts/note-recovery-readable-v6.cjs` と `note-recovery-presentation.cjs` の HISTORICAL に固定し、変更前の claim は v6 として復旧照合する。公開済み記事は変更しない。

- 2026-11-01 追記（本人指示「名前をそろえる」）：記事末尾の「🔄 コロがし検証対象」欄も v7 では「⭐ 中心の買い目」に変え、注意書きを「AIがいちばん自信のある買い目です。上の買い目と同じもので、追加で買うことを勧めるものではありません。／この買い目の成績は、上の買い目全体の成績とは別に数えます。」にする。買い目・順番・点数は v3 の欄と同じ。`scripts/note-plain-presentation.cjs` が v3 の欄を変換・逆変換して既存の固定パーサで検証するため、`note-korogashi-presentation.cjs` は変更しない（v3〜v6 の復旧照合はそのまま）。公開証明の modelSubset.label は v7 だけ「⭐ 中心の買い目」。
- 2026-11-01 追記（本人指示）：v7 では合計欄の「区分別は延べN点。同じ買い目は合計で1点と数えます。」を「区分ごとの点数を足すとN点です（同じ買い目は合計では1点と数えます）。」にする。`note-plain-presentation.cjs` の相互変換で行うため `note-category-article.js` は変更しない。

## 2026-11-10 表紙をAI・データ感のデザインへ刷新（本人承認）

本人がPR #1436の新デザインへの切り替えを選択。2026-10-04承認の3枚の表紙指定より優先する。ファイル名と種類の対応（normal / escape / manshu、一覧 `chappy-index-cover.jpg`、ヘッダー `chappy-cover.jpg`）、保存原本のarticleSeriesでの選択、左下の日付・場・R・締切の帯の位置・大きさは変えず、帯は濃紺・水色の配色にする。

- escapeのバッジは「本命予想」（記事タイトル・原本・独立監視区分は従来どおり）。チャッピー少年は使わない。的中速報用 `chappy-hit-cover.jpg` は素材のみで未接続。
- 生成元は `scripts/design/make_note_covers.py`。社員の顔イラスト原画は `assets/note/cover-faces/`（組織図ページの400x400画像と同一。`assets/staff` のプロフィール表とは別物）。Python Playwrightで `CHROMIUM_PATH=/opt/pw-browsers/chromium python3 scripts/design/make_note_covers.py` を実行すると再生成できる（Noto Sans CJK JPが必要）。投稿ごとの画像生成APIは使わない。
- 公開済み記事の本文・買い目・価格・公開日時・表紙は変更しない。main反映と、次の新規公開記事での表紙表示確認は別に報告する。


## 2026-11-11 予約はBrowser Use接続の後に作る

Browser Useの残高不足（`browser_use_create_failed_402`）で、接続前に作った永久予約だけが残り、その記事が再投稿されない事象が同日8回発生した。`scripts/note-github-ui-transport.js` の順序を、表紙生成 → Browser Useセッション作成 → CDP接続 → 原子的予約（`note-draft-claim`）→ note編集画面を開く → 本文入力、へ変更した。

- セッション作成とCDP接続はnoteへ書き込まないため、ここで失敗しても記事は存在しない。予約は作られず、同じ記事は締切前の次回実行で再び対象になる。キューはその場で停止し、後続レースを続けて試さない。
- 予約はnote編集画面を開く前に必ず作る。予約後の失敗（編集画面の未準備、本文入力、公開結果不明など）は従来どおり予約を残し、削除・解除・自動再投稿をしない。価格、元原稿監査、締切120秒超、匿名公開検証は変更していない。
- 既に予約だけが残った過去の記事（同日の8件を含む）は復活させない。予約の削除や締切後の投稿は行わない。
- これは順序の修正であり、Browser Useの402そのもの（利用枠・支払い）は解消しない。402が続く間は新規公開は行われない。検証: `node --test scripts/note-queue-expiry.test.cjs`。main反映と実レースでの確認は別に報告する。

## 2026-11-11 記事のジャンル・タグの定義（公開処理へは未接続）

本人依頼により、記事の種類ごとのジャンルとハッシュタグを `config/note-article-tags.json` と `scripts/note-article-tags.js` に定義した。ジャンルは AI展開予想（normal）・本命予想（escape）・万舟予想（manshu）。タグは種類別2個＋「ボートレース＋場名」＋共通4個の計7個。種類は保存原本の articleSeries だけで決め、本文や本命艇、「万舟」の出現で分類し直さない。

- これは定義とテストだけで、noteの公開画面へタグを入力する処理は接続していない。公開設定画面（ログイン後の `editor.note.com`）のタグ欄で、入力確定のキー操作が投稿を誤って確定させないことを実画面で確認できていないため。
- 2026-11-11 公開画面の確認（ログインなし・Chromium）：公開設定で付けたタグは本文要素 `.note-common-styles__textnote-body` の外に表示され、本文の innerText に入らない（他の作者の公開記事 `nc3533401f117` で本文内のタグリンク0件）。本文に `#タグ` を直接書いた記事では本文内にリンクが入る（`na9844b27c603`、`n1fc6e599c30c`）。したがってタグは公開設定欄にだけ入れ、本文には書かない。チャッピーの公開記事 `n695f8a0a7460` は現在タグ0件で、本文要素は1個。これは表示位置の確認であり、タグ入力の動作確認ではない。
- 接続する場合は、予約後・公開クリック前の工程に、失敗しても公開を止めない形で追加し、実画面での確認を先に行う。公開済み記事へタグを後付けしない。
- 検証: `node --test scripts/note-article-tags.test.js`（note-regressionのCIには未登録）。

## 2026-11-11 タグ欄の読み取り観測と402の理由コード

- 公開設定画面でタグ欄を読むだけの観測（`scripts/note-hashtag-observation.js`）を、価格設定の後・公開クリックの前に追加した。入力・クリック・フォーカスはせず、最大3秒、失敗しても公開を止めない。ログ `NOTE_UI_HASHTAG_FIELD=` に、タグ欄の個数・要素の種類・フォーム内かどうか・フォームの送信ボタン数だけを出す（画面の文言は出さない）。タグ入力はまだ接続していない。次に公開が成功した実行のログで、Enterが投稿を確定させ得る構造かを判断する。
- Browser Useのセッション作成が拒否された場合、エラーに応答の短い理由コードだけを付ける（例 `browser_use_create_failed_402_<code>`）。残高や上限の金額、メッセージ本文はログに出さない。2026-11-11は公開11回に加え、無料一覧の更新（Update note marketing）も同じ402で失敗している。理由コードが取れるのはこの変更のmain反映後の実行から。
- 検証: `node --test scripts/note-hashtag-observation.test.js` と `node scripts/note-github-ui-transport.test.js`。

## 2026-11-13 GitHubのブラウザで直接ログインする確認（authのみ・本人の疑問「Browser Useに課金しないと自動投稿できないのか」）

自動投稿に必要なのは「noteにログインしたブラウザを機械が操作できること」で、Browser Useはその置き場所の1つである。課金なしの候補として、GitHub Actionsの中のブラウザがメールアドレス（またはnote ID）とパスワードで直接ログインする経路の確認を追加した。以前不採用にしたのはXアカウント経由のログインで、この方式は未試行。

- `scripts/note-direct-login.js`。`Note GitHub UI Transport` の手動実行で `mode=auth`・`browser=github` を選んだときだけ動く。ログイン画面を開き、1回だけログインを試し、編集画面のタイトル欄・本文欄が使えることを確認して終了する。記事の入力・予約・公開はしない。draft／publish／recover では使えない（`direct_login_auth_mode_only`）。
- 必要なSecretは `NOTE_LOGIN_ID` と `NOTE_LOGIN_PASSWORD`（本人がiPhoneで登録）。値とページ本文はログに出さず、固定の結果コードだけを出す。失敗しても自動で再試行しない（連続失敗によるアカウント制限を避ける）。
- 確認済み：ログイン画面に「メールアドレス または note ID」「パスワード」の欄と「ログイン」ボタンが各1つあること（ログインなしで画面を読んだだけ）。未確認：GitHubのサーバーからのログインをnoteが受け付けるか、機械よけや本人確認が出ないか。実アカウントでの手動実行1回で判断する。
- この確認が通っても、公開処理はまだBrowser Use経由のままである。公開をこの経路へ切り替えるのは、確認結果を見てからの別の変更とする。「既存アカウントの認証方式変更を前提にしない」という取り決めとの関係（パスワードの利用）は本人の判断による。
- 検証: `node --test scripts/note-direct-login.test.js`、`node scripts/note-github-ui-transport.test.js`。
- 2026-11-13 事前調査：2025年6月の個人開発記録に、GitHub Actionsからnoteへメール・パスワードでログインする自動投稿がreCAPTCHAで止まった例がある（`g-recaptcha-response`）。同じ筆者は別の記録で、ログイン済みブラウザのセッションCookieを再利用する方式へ切り替えている。いずれも第三者の過去の記録で、現在のnoteと本アカウントでの結果は未確認。2026-11-15の診断修正後は、ログイン画面に残った場合に既存の確認用部品を観測し、可視の部品があれば `note_login_verification_component_visible`、部品はあるがすべて不可視なら `note_login_verification_component_detected`、部品がなければ `note_login_not_accepted` と報告する。可視のバッジやチェック欄を含め、部品の存在・可視性だけで機械よけによる拒否、明示的なチャレンジ、ID・パスワードの誤りとは断定しない。件数・可視性の取得失敗や不正値、観測上限64件超は `note_login_verification_observation_failed` とし、部品なしや不受理へ読み替えない。旧版runの `note_login_bot_check` からも、可視のチャレンジがあったか、資格情報が正しかったか、停止原因は遡って判断できない。ログイン送信は従来どおり1回だけで、自動再試行しない。
- 2026-11-14 レビュー指摘への対応（PR #1469）：ブラウザのライブラリは、入力に失敗したときのエラー文に入力値そのものを載せる（Playwright 1.55.0 の Call log に `fill("入力値")`）。そのままだとIDやパスワードが `NOTE_UI_TRANSPORT_FAILED=` の出力に混ざるため、この確認処理が外へ出すエラーは、あらかじめ決めたコードだけに限定した。画面を開く・欄を探す・入力・送信・結果確認・編集画面確認・ブラウザ起動のどこで失敗しても、元のエラー文・原因・スタックは引き継がず、段階ごとの固定コード（例 `note_login_input_failed`）に置き換える。実ブラウザで、無効化したパスワード欄への入力失敗を再現し、修正前は出力にダミーのパスワードが含まれ、修正後は固定コードだけになることを確認した。実アカウントでの実行と、GitHubのSecretマスク後の表示は未確認。

## 2026-11-16 保存したログイン状態でGitHubのブラウザが編集画面へ届くかの確認（authのみ）

Browser Useの残高0（402）で公開が止まっているため、課金なしの候補として、本人のパソコンでログインした状態（Playwright `storageState`）をGitHub Actionsのブラウザで再利用する経路を確認する。本人がパソコンの利用を選んだため、iPhoneだけで完結する要件より、この節の手順を優先する（Issue #1460 の引き継ぎ）。

- 本人のWindowsパソコンで、専用プロファイルのChromeを開き、本人がnoteへログインした。同じブラウザで `https://note.com/notes/new` から編集画面のタイトル欄・本文欄の表示を確認した（入力なし）。note.com のCookieだけを取り出し、base64にしてSecret `NOTE_STATE_JSON_BASE64` へ登録した（2026-11-15 21:13 UTC）。一時ファイルは登録後に削除した。Cookie・stateは会話、リポジトリ、ログに出していない。
- `scripts/note-saved-state-auth.js`。`Note GitHub UI Transport` の手動実行で `mode=auth`・`browser=github-state` を選んだときだけ動く。Secretのstateを読み込んだブラウザで編集画面を1回開き、タイトル欄・本文欄が使えることを確認して終了する。ログイン操作・記事の入力・予約・公開はしない。draft／publish／recover では使えない（`saved_state_auth_mode_only`）。
- ログへ出すのは固定の結果コードだけ。ブラウザの例外文・Cookie・ページ本文は出さない。失敗しても自動で再試行しない。
- 未確認：noteが、GitHubのランナーからのセッション再利用を受け付けるか。セッションの有効期間。main反映後の手動実行1回で判断する。
- この確認が通っても、公開処理はまだBrowser Use経由のままである。公開をこの経路へ切り替えるのは、確認結果を見てからの別の変更とする。
- 検証: `node --test scripts/note-saved-state-auth.test.js`、`node scripts/note-github-ui-transport.test.js`。

## 2026-11-16 保存した状態の確認は「画面あり」のブラウザで行う

PR #1474 のmain反映後、手動実行 run 43788103199（`mode=auth`・`browser=github-state`）は `note_editor_fields_not_ready` で停止した。`NOTE_UI_STATE_LOADED=true`、最終的な場所は `editor_https`（ログイン画面へは戻されていない）、タイトル欄・本文欄は未検出、frame 1件。

- 本人のパソコンで同じ保存状態を使って切り分けた。画面なし（headless）のChromeでは同じ `note_editor_fields_not_ready`（場所 `editor_https`・欄なし）。画面あり（通常のウィンドウ）のChromeでは編集画面のタイトル欄・本文欄が使えた。入力はしていない。
- したがって、この停止は保存状態やGitHubの場所より先に、画面なしのブラウザで編集画面の欄が出ないことで説明できる。Playwright同梱Chromiumでの画面あり確認は、パソコンへの取得が通信で完了せず未実施。
- 確認処理は通常のウィンドウで開く（`LAUNCH_OPTIONS = { headless: false }`）。workflowは `browser=github-state` のときだけ `xvfb-run -a` で仮想の画面を与える。ブラウザの名乗りや指紋の変更、機械よけの解決手段は使わない。
- 未確認：GitHubのランナーで画面ありにすれば欄が出るか。main反映後の手動実行1回で判断する。通らなければ、パソコンに投稿させる案（Issue #1460 のB）を検討する。
- 公開処理はBrowser Use経由のまま変更していない。

## 2026-11-16 公開処理を「保存したログイン状態」の経路へ切り替えられるようにする

PR #1476 のmain反映後、手動実行 run 43792690334（`mode=auth`・`browser=github-state`）は成功した（`NOTE_UI_STATE_LOADED=true`・`NOTE_UI_EDITOR_READY=true`、入力・公開なし）。GitHubのランナーの通常ウィンドウのブラウザが、本人の保存したログイン状態でnote編集画面のタイトル欄・本文欄まで届いた。これを受け、auth／draft／publish／recover と無料一覧の更新（Update note marketing）が、ログイン済みブラウザの出どころを選べるようにした。

- 切り替えはリポジトリ変数 `NOTE_UI_ROUTE`。`saved-state` のとき、ランナー自身のブラウザ（通常ウィンドウ・`xvfb-run`）へSecret `NOTE_STATE_JSON_BASE64` の状態を読み込む。未設定のときは従来どおりBrowser Use。mainへの反映だけでは経路は変わらない。変数を消せば元へ戻る。
- `scripts/note-github-ui-transport.js` の `prepareNoteBrowser` が経路を1か所で決める。どちらの経路も「最初のcontextがログイン済み」のブラウザを返すため、予約・本文入力・表紙・公開設定・公開クリック1回・ログインなしの公開確認・receiptの処理は同じコードのまま。公開の条件（保存原本のSHA一致、展示後、中心1〜7点、締切120秒超、readable-v7・0円、原子的予約、結果不明なら再投稿しない）は変更していない。
- 順序も同じ：資格情報の確認 → 表紙生成 → ブラウザを開く → 原子的予約 → 編集画面。`saved-state` で状態が無い・壊れている・空の場合と、ブラウザを開けない場合（`note_state_browser_start_failed`）は予約を作らずに止まる。ブラウザの例外文は状態を含み得るため固定コードへ置き換える。
- Browser Useの経路はそのまま残す。`saved-state` ではBrowser UseのAPIを呼ばないので、402は発生しない。
- 未確認：`saved-state` での本文入力・表紙のアップロード・公開設定・公開クリック・公開確認（authで確かめたのは編集画面の欄まで）。Browser Useは日本のプロキシ経由だったが、ランナーは海外にあり、noteの表示や受け付けが同じかは実記事で確かめる。ログイン状態の有効期間と、利用のたびにCookieが更新される場合に保存した状態が古くなるかも未確認。切れた場合は `note_editor_session_not_ready_<host>` で予約後に止まり得るため、本人のパソコンでログインし直してSecretを更新する。
- 開始の証拠は、変数を設定した後の最初の公開receiptとログインなし画面での確認であり、main反映や変数の設定だけでは再開済みとしない。
- 検証: `node --test scripts/note-saved-state-auth.test.js`、`node scripts/note-github-ui-transport.test.js`、`node --test scripts/note-queue-expiry.test.cjs`、`node --test scripts/note-marketing.test.js scripts/note-marketing-reports.test.js`。

## 2026-11-16 公開できる買い目を10点までに（readable-v8、本人指示）

本人の指示で、記事を公開できる「中心の買い目」（保存済みの実戦厳選）の点数を1〜7点から1〜10点へ広げた。予想そのものは以前から成立展開時に最大10点（docs/CHAPPY_CHARTER.md）で、8〜10点のレースは公開ゲートで `publication_ticket_count_exceeds_7` として見送られていた。予想・買い目の作り方・オッズ・順序は変えていない。

- 上限の正本は `scripts/note-ticket-limit.cjs` の `MAX_PUBLICATION_TICKETS = 10`。公開ゲート（`note-publication-source.js`・`note-github-ui-transport.js`）、無料一覧（`note-marketing-content.js`）、結果判定（`note-marketing-reports.js`・`note-published-ticket-sections.js`）、X告知（`note-marketing-social.js`）、結果カード（`note-result-card.cjs`）が同じ値を読む。見送りの固定コードは `publication_ticket_count_exceeds_limit`／`ticket_count_exceeds_limit` に改名した。
- 新規公開は readable-v8。v8 は v7 の本文をそのまま使い、記事末尾の「⭐ 中心の買い目」欄だけが1〜10点を受け付ける。1〜7点のときは title・無料部分・買い目欄・全文が v7 と同じバイト（テストで照合）。価格は0円のまま。
- v3 の欄（`note-korogashi-presentation.cjs`、1〜7点）と v7 の言い回し（`note-plain-presentation.cjs`）は復旧照合のため1バイトも変えていない。v8 用の欄は `scripts/note-center-presentation.cjs` が同じ規則を点数だけ広げて持つ。
- v7 は `scripts/note-recovery-readable-v7.cjs`（変更前の renderer と同一バイト）と `note-recovery-presentation.cjs` の HISTORICAL（指紋12個）に固定した。変更前の claim は v7 として復旧照合し、v7 のコードは8点以上を受け付けない。公開済み記事の本文・買い目・receipt は変更しない。
- 11点以上は保存原本の監査（`STORED_TICKETS_INVALID`）で止まる。独立監視の原本（`note-independent-monitor-source.js`）とコロがしの1レース（`note-korogashi-draft.cjs`・`note-korogashi-lifecycle.cjs`）は1〜7点のまま。8〜10点の記事はコロがしの対象にならず、切り詰めもしない。
- 変えていないこと：保存原本のSHA一致、展示後、締切120秒超、0円、同じレース・種類は1回、本文入力前の原子的予約、「投稿する」1回、結果不明なら再投稿しない、ログインなし画面での全文一致確認とreceipt。
- 未確認：8〜10点の実記事の公開（main反映後の最初の該当レースで確認）、結果カードの画像に8〜10点の記事が載ったときの実表示。
- 検証: `node scripts/note-publication-source.test.js`（8点・10点の公開payload、証明、締切後の照合、v7では拒否、11点は監査で停止）、`node --test scripts/note-free-explanation.test.cjs`（v8＝v7のバイト、固定v7）、`node --test scripts/note-recovery-presentation.test.cjs`（v7 claimの復旧）、`node scripts/note-github-ui-transport.test.js`、`node --test scripts/note-korogashi-draft.test.cjs`。

## 2026-11-16 独立展開の買い目を2つの区分に載せる（readable-v9、本人決定）

10点までへの変更後、当日の保存原本 129件のうち 61件（最新の原本で数えると53レース中22レース）が `readable_category_membership_missing` で見送りになった。保存済みの実戦厳選に、4つの保存プール（`mainSheet.tickets`・`coverTickets`・`flowTickets`・`manshuSheet.tickets`）のどれにも入っていない「独立展開」の買い目があり、記事に載せる区分が無かったためである。本人の決定で、区分を2つ足した。

| 区分名（本人決定） | 保存原本の `scenarioClassificationReason` | 意味 |
|---|---|---|
| 🌀 波乱のシナリオ | 別頭の独立展開 | 本命とは別の艇が1着になる展開 |
| 😼 チャッピーの「もしかして」 | 残し艇を使う押さえ展開 | 1着の流れは同じで、別の艇が2・3着に残る展開 |

- 区分名は Claude と ChatGPT（チャッピー）で共通。記事・報告・会話でこの表記をそのまま使う。
- 載せる条件：通常AI記事で、`baselinePracticalTickets` の行が `category: 独立展開`・`candidateKind: independent-scenario`・上表の理由を持ち、`record.prediction.practicalTickets` の同じ券も同じ分類であること。4つのプールに入っている券は、分類が独立展開でもそのプールの区分のまま。
- 振り分けは保存された分類だけで決める。オッズ・順位・結果では決めない。上表以外の分類（例：検証済み救済）や分類が食い違う券がプール外にあれば、従来どおり記事全体を見送る。
- 並びは 本命 → 押さえ → 流し → 万舟狙い → 🌀 → 😼 → 参考予想 → 合計 → ⭐ 中心の買い目。該当券があるときだけ区分を出す。該当券が無い記事は readable-v8 と title・無料部分・買い目欄・全文が同じバイト（テストと実データで照合）。
- 2つの区分は公開予想（的中判定の対象）に含む。無料部分の点数の内訳にも区分名と点数が出る（券そのものは出ない）。的中時の掲載欄名もこの区分名になる（`note-result-presentation.js`、結果カード `note-result-card.cjs`）。元区分の表示（本命・押さえ・流し・万舟狙い）は従来の4プールだけで、この2区分に当たった場合は掲載欄名で伝える。
- 正本は `scripts/note-scenario-presentation.cjs`。`note-category-article.js`・`note-korogashi-presentation.cjs`・`note-plain-presentation.cjs`・`note-center-presentation.cjs`・`note-ticket-limit.cjs` は1バイトも変えていない。v8 は `scripts/note-recovery-readable-v8.cjs` と HISTORICAL（指紋14個）に固定し、変更前の claim は v8 として復旧照合する。公開済み記事は変更しない。
- 変えていないこと：予想・買い目・点数・順序、1〜10点、展示後、締切120秒超、0円、同じレース・種類は1回、原子的予約、「投稿する」1回、結果不明なら再投稿しない、ログインなし画面での全文一致確認とreceipt。独立監視の記事には区分を足さない。
- 実データ（2026-11-16 の保存原本 129件、読むだけ）：68件は v8 と同じバイト、58件が新しく公開可能、3件は「検証済み救済」の券がプール外のため見送りのまま。最新の原本で数えると 53レース中 52レースが公開可能。
- 未確認：この2区分を含む実記事の公開と、note の本文での絵文字・かぎかっこの表示（ログインなし画面での全文一致確認で確かめる）、的中時の結果カードの実表示。
- 検証: `node scripts/note-publication-source.test.js`、`node --test scripts/note-free-explanation.test.cjs scripts/note-recovery-presentation.test.cjs scripts/note-result-card.test.cjs`。


## 2026-11-16 本人承認：本命の見直しと記事・アプリの共通表示

本人が「本命は変えていい！」と明示承認。新規公開は readable-v10・0円とし、通常AI記事の「🎯 本命」は保存済みの実戦厳選を最初に一度だけ表示する。残りは「追加候補」「穴候補（配当未確認）」「参考予想（別集計）」へ重複なしで分け、アプリも同じ `js/forecast-reader-contract.js` を使う。旧本命プールの成績を新本命へ読み替えず、元券・元順序・区分別の元台帳・公開済み記事は保持する。独立記事の本文はv9と同じで、系列も混合しない。

正本は `scripts/note-reader-presentation.cjs`。新規publisher/source/receiptはv10の本文・本命subset証明・元原稿SHAを照合する。v1〜v9のclaimは各凍結版で復元し、v9を新しい本命の意味へ読み替えない。展示後・締切余裕・購入見送り・原子的予約・結果不明時の再投稿停止・匿名全文確認は維持する。

この表示変更自体は予想精度改善の実証ではない。本命や将来の選定ロジックの改善は、展開→コース→ST/スリット→展示/足→残し/拾いの保存根拠を使い、同点数比較と未使用期間の検証を行う。過去原本への結果に合わせた後付けや、1号艇以外へ件数を合わせる変更は行わない。Claude Codeにも同じPR・固定head・共通contractを共有し、別実装を作らない。


## 2026-11-18 無料一覧の更新確認は反映の遅れを待つ

11/18は Update note marketing の無料一覧の更新が `marketing_public_content_mismatch` で9回失敗した。どの回も「更新する」を押した約10秒後に失敗しており、次の実行ではその回の更新内容が公開画面に出ていたことを照合して受け入れている（手動変更の警告は出ていない）。公開画面への反映が、確認の待ち時間（1.5秒×4回）より遅れていた可能性が高い（反映時刻は直接測っていない）。同日17:20以降の6回は、変更前のコードのままで成功しており、遅れは時間帯によって出たり出なかったりする。失敗した実行では、一覧に依存するコロがしの掲載確認とBufferジョブが行われない。

- 更新後の公開画面の確認を、2・3・5・5・10・10・10・15秒の間隔で最大9回（待機の合計は約1分）に延ばす。「更新する」を押すのは従来どおり1回だけ。
- 各読み取りにはページ表示の時間切れ（最大約60秒）があるため、確認開始から90秒を過ぎる待機は始めない。最後の読み取りが時間切れになった場合を含め、確認全体はおおむね150秒以内。update ジョブの10分の制限内に収まる見込みだが、編集画面の操作や guide の更新はこの外側で、全体の所要時間は保証しない（ツムギ班のレビューで指摘）。
- 最後まで一致しない場合は `NOTE_MARKETING_VERIFY_MISMATCH=` に、本文が一致したか、足りないリンク数、余分な記事リンク数、読んだ回数、経過時間だけを出す。本文やリンクの中身は出さない。
- 本文・リンクの照合条件、無料設定の確認、更新前の意図記録（CAS）、手動変更の検出は変えない。
- この環境からは note.com に接続できないため、実際の反映時間は測っていない。反映後のログで確認する。

## 2026-11-27 新規の無料記事は本命から読める短い構成にする

新規公開は readable-v11・0円。冒頭はレースと締切、展開の見立ての2行にまとめ、その直後に本命の買い目を載せる。通常予想は各区分の見出しに点数を添え、公開予想と参考追加の内訳を末尾の1行で示す。買い目の下に、締切前の保存データで確認できた中心艇の平均ST・展示ST・展示タイム、6艇がそろう場合の展示タイム順位、隣艇との展示ST差を掲載する。F・L付きの展示STは表記を保持し、秒差の計算から外す。通常予想の案内リンクと年齢の注意も買い目の下に置く。

独立予想は冒頭から買い目へ進み、既存の区分・中心の買い目と保存済みの理由を保持する。全系列で元券、買い目の成績集計、価格は従来どおり。過去の公開・復旧は記録された版の本文と証明に従う。
