// Paste as a separate blank query named ChappyWeekly. Replace only these pins.
// SHA256 is verified by receive-excel-weekly-ledger.cjs before copying. This M
// query checks receipt/status identity, declared fingerprints, sizes and schema;
// it does not hash bytes or authenticate GitHub. Revalidate after local changes.
let
    Root = "SET_VERIFIED_WEEKLY_DIRECTORY",
    ExpectedStatusSha256 = "SET_TRUSTED_WEEKLY_STATUS_SHA256",
    Repository = "takechanman12250711-oss/chappy-boatrace-ai",
    Contract = "excel-weekly-ledger-v1-prototype",
    Fail = (message as text) as any => error Error.Record("ChappyWeeklyImport", message, null),
    Require = (condition as logical, message as text, value as any) as any => if condition then value else Fail(message),
    IsHash = (value as any) as logical => Value.Is(value, type text) and Text.Length(value) = 64 and Text.Select(value, {"0".."9"} & {"a".."f"}) = value,
    Join = (leaf as text) as text => Text.TrimEnd(Root, {"\", "/"}) & "\" & leaf,
    ReadJson = (leaf as text) as any => Json.Document(Binary.Buffer(File.Contents(Join(leaf)))),
    ReceiptRaw = ReadJson("receipt.json"),
    Receipt = Require(IsHash(ExpectedStatusSha256) and
        ReceiptRaw[version] = "chappy-weekly-receipt-v1" and ReceiptRaw[status] = "complete" and
        ReceiptRaw[sourceRepository] = Repository and ReceiptRaw[producerContract] = Contract and
        ReceiptRaw[statusSha256] = ExpectedStatusSha256 and ReceiptRaw[rows][weekly] = 6 and ReceiptRaw[rows][manifest] = 14 and
        ReceiptRaw[validation][externalStatusAndIdentityPins] = true and ReceiptRaw[validation][allEightFilesSha256] = true and
        ReceiptRaw[validation][sourceAndSavedProjection] = true and ReceiptRaw[validation][sourceFilesWritten] = false and
        ReceiptRaw[accounting] = "model-simulation-not-actual-purchase",
        "A complete, externally pinned weekly receipt is required. Do not use a prediction/research batch or another snapshot.", ReceiptRaw),
    StatusBytes = Binary.Buffer(File.Contents(Join("status.json"))),
    StatusSized = Require(Binary.Length(StatusBytes) = Receipt[files][#"status.json"][bytes] and
        Receipt[files][#"status.json"][sha256] = ExpectedStatusSha256,
        "Status size or declared fingerprint differs from the receiver receipt.", StatusBytes),
    StatusRaw = Json.Document(StatusSized),
    Status = Require(StatusRaw[version] = Contract and StatusRaw[status] = "complete" and StatusRaw[csvGenerated] = true and
        StatusRaw[sourceRepository] = Repository and StatusRaw[sourceIssue] = 1442 and StatusRaw[rows] = Receipt[rows][weekly] and
        StatusRaw[readRef] = Receipt[readRef] and StatusRaw[readCommittedAtUtc] = Receipt[readCommittedAtUtc] and
        StatusRaw[code][ref] = Receipt[producerCodeRef] and StatusRaw[exportedAtUtc] = Receipt[producerExportedAtUtc] and
        StatusRaw[sourceComment][id] = Receipt[sourceComment][id] and StatusRaw[sourceComment][url] = Receipt[sourceComment][url] and
        StatusRaw[sourceComment][updatedAt] = Receipt[sourceComment][updatedAt] and
        StatusRaw[sourceComment][retrievedAtUtc] = Receipt[sourceComment][retrievedAtUtc] and
        StatusRaw[sourceComment][bodySha256] = Receipt[sourceComment][bodySha256] and
        StatusRaw[sourceComment][envelopeSha256] = Receipt[sourceComment][envelopeSha256] and
        StatusRaw[reportGeneratedAt] = Receipt[reportGeneratedAt] and StatusRaw[chappyLedgerGeneratedAt] = Receipt[chappyLedgerGeneratedAt] and
        StatusRaw[forwardGeneratedAt] = Receipt[forwardGeneratedAt] and StatusRaw[reportGenerationCommit] = null and StatusRaw[reportGenerationRun] = null,
        "The weekly status and received snapshot identity differ.", StatusRaw),
    NumberValue = (value as nullable text) as nullable number =>
        if value = null then null else let number = Number.FromText(value, "en-US") in
            if not Number.IsNaN(number) and number <> #infinity and number <> -#infinity then number else Fail("Invalid finite saved number."),
    IntegerValue = (value as nullable text) as nullable number =>
        if value = null then null else let number = NumberValue(value) in
            if Number.RoundTowardZero(number) = number and Number.Abs(number) <= 9007199254740991 then Int64.From(number)
            else Fail("Invalid safe integer; do not round saved values."),
    ReadTable = (name as text, headers as list, integers as list, numbers as list, rowCount as number) as table =>
        let
            Descriptor = Record.Field(Status[files], name),
            ReceivedDescriptor = Record.Field(Receipt[files], name),
            Bytes = Binary.Buffer(File.Contents(Join(name))),
            Sized = Require(IsHash(Descriptor[sha256]) and Descriptor[sha256] = ReceivedDescriptor[sha256] and
                Descriptor[bytes] = ReceivedDescriptor[bytes] and Binary.Length(Bytes) = Descriptor[bytes],
                "CSV size or declared fingerprint differs; validate the weekly bundle again.", Bytes),
            Csv = Csv.Document(Sized, [Delimiter=",", Columns=List.Count(headers), Encoding=65001, QuoteStyle=QuoteStyle.Csv, ExtraValues=ExtraValues.Error]),
            Promoted = Table.PromoteHeaders(Csv, [PromoteAllScalars=true]),
            Schema = Require(Table.ColumnNames(Promoted) = headers and Table.RowCount(Promoted) = rowCount,
                "Weekly CSV schema or row count differs.", Promoted),
            TextOnly = Table.TransformColumnTypes(Schema, List.Transform(headers, each {_, type text}), "en-US"),
            Nullable = Table.TransformColumns(TextOnly, List.Transform(headers, (column) => {column, (value) => if value = "" then null else value, type nullable text})),
            Typed = Table.TransformColumns(Nullable,
                List.Transform(integers, each {_, IntegerValue, Int64.Type}) & List.Transform(numbers, each {_, NumberValue, type nullable number}))
        in Typed,
    weekly = ReadTable("weekly-ledger.csv", {"contract_version","source_repo","source_issue","source_comment_id","source_comment_url","source_body_sha256","source_comment_created_at","source_comment_updated_at","source_retrieved_at_utc","read_ref","read_ref_committed_at_utc","exported_at_utc","report_generated_at","chappy_ledger_generated_at","forward_generated_at","freshness_status","row_id","series","period_kind","period_from","period_to","period_scope","saved_forward_status","comparison_group","comparison_arm","same_stake_basis","races","hits","tickets","model_stake_yen","model_return_yen","saved_model_profit_yen","saved_hit_rate_pct","saved_roi_pct","comparison_roi_diff_pp","comparison_roi_diff_ci95_low_pp","comparison_roi_diff_ci95_high_pp","pending_races","refund_yen","candidate_id","generation_commit","generation_run","adoption_status","accounting_basis","missing_evidence_json","saved_row_json"},
        {"races","hits","tickets","model_stake_yen","model_return_yen","saved_model_profit_yen","pending_races","refund_yen"},
        {"saved_hit_rate_pct","saved_roi_pct","comparison_roi_diff_pp","comparison_roi_diff_ci95_low_pp","comparison_roi_diff_ci95_high_pp"}, Receipt[rows][weekly]),
    manifest = ReadTable("manifest.csv", {"contract_version","source_repo","read_ref","read_ref_committed_at_utc","exported_at_utc","row_kind","item_path","git_blob","sha256","bytes","row_count","details_json"}, {"bytes","row_count"}, {}, Receipt[rows][manifest]),
    ReportDescriptor = Status[files][#"saved-report.json"],
    ReceivedReportDescriptor = Receipt[files][#"saved-report.json"],
    ReportManifestRows = Table.SelectRows(manifest, each [item_path] = "saved-report.json"),
    ReportManifest = Require(Table.RowCount(ReportManifestRows) = 1,
        "Exactly one saved-report manifest row is required.", ReportManifestRows{0}),
    ReportBytes = Binary.Buffer(File.Contents(Join("saved-report.json"))),
    ReportSized = Require(IsHash(ReportDescriptor[sha256]) and
        ReportDescriptor[sha256] = ReceivedReportDescriptor[sha256] and ReportDescriptor[sha256] = ReportManifest[sha256] and
        ReportDescriptor[bytes] = ReceivedReportDescriptor[bytes] and ReportDescriptor[bytes] = ReportManifest[bytes] and
        Binary.Length(ReportBytes) = ReportDescriptor[bytes] and
        ReportManifest[contract_version] = Contract and ReportManifest[source_repo] = Repository and
        ReportManifest[read_ref] = Status[readRef] and ReportManifest[read_ref_committed_at_utc] = Status[readCommittedAtUtc] and
        ReportManifest[exported_at_utc] = Status[exportedAtUtc] and ReportManifest[row_kind] = "saved-input" and
        ReportManifest[git_blob] = null and ReportManifest[row_count] = null and ReportManifest[details_json] = null,
        "Saved report size, declared fingerprint or manifest identity differs; validate the weekly bundle again.", ReportBytes),
    ReportRaw = Json.Document(ReportSized),
    Report = Require(Value.Is(ReportRaw, type record), "The saved weekly report must be a record.", ReportRaw),
    ForwardRaw = Report[holdPickupForward],
    Forward = Require(Value.Is(Report[week], type record) and Value.Is(Report[chappy], type record) and
        Value.Is(ForwardRaw, type record) and Value.Is(ForwardRaw[period], type record) and Value.Is(ForwardRaw[summary], type record) and
        List.Contains({"collecting", "checkpoint-reached"}, ForwardRaw[status]) and
        Report[generatedAt] = Status[reportGeneratedAt] and Report[chappy][ledgerGeneratedAt] = Status[chappyLedgerGeneratedAt] and
        ForwardRaw[generatedAt] = Status[forwardGeneratedAt],
        "Saved report/ledger/forward shape or generation times differ from the weekly status.", ForwardRaw),
    // The condition consumes Forward even when the namespace is absent. Do not
    // leave validation in an unused let binding: M evaluates values lazily.
    SourceMetadata = if Record.HasFields(Forward, "sourceMetadata") then
        Require(Value.Is(Forward[sourceMetadata], type record), "Saved forward sourceMetadata must be a record.", Forward[sourceMetadata]) else [],
    ForwardMetadataFields = {"schemaVersion","id","usableForPrediction","automaticApplication","adoptionGate","prospectiveStartDate","variant","checkpointRaces","frozenModuleSha256","actualModuleSha256"},
    forwardMetadata = #table(type table [field=text, recorded=logical, value_json=nullable text],
        List.Transform(ForwardMetadataFields, (field) =>
            let Recorded = Record.HasFields(SourceMetadata, field)
            in {field, Recorded, if Recorded then Text.FromBinary(Json.FromValue(Record.Field(SourceMetadata, field)), TextEncoding.Utf8) else null})),
    receipt = #table(type table [field=text, value=nullable text], {
        {"contract", Receipt[producerContract]}, {"source_repository", Receipt[sourceRepository]},
        {"external_status_sha256", Receipt[statusSha256]}, {"read_ref", Receipt[readRef]}, {"producer_code_ref", Receipt[producerCodeRef]},
        {"receiver_code_ref", Receipt[receiverCode][ref]}, {"comment_id", Text.From(Receipt[sourceComment][id], "en-US")},
        {"comment_url", Receipt[sourceComment][url]}, {"comment_body_sha256", Receipt[sourceComment][bodySha256]},
        {"comment_updated_at", Receipt[sourceComment][updatedAt]}, {"comment_retrieved_at_utc", Receipt[sourceComment][retrievedAtUtc]},
        {"read_committed_at_utc", Receipt[readCommittedAtUtc]}, {"producer_exported_at_utc", Receipt[producerExportedAtUtc]},
        {"received_at_utc", Receipt[receivedAtUtc]}, {"report_generated_at", Receipt[reportGeneratedAt]},
        {"chappy_ledger_generated_at", Receipt[chappyLedgerGeneratedAt]}, {"forward_generated_at", Receipt[forwardGeneratedAt]},
        {"weekly_rows", Text.From(Receipt[rows][weekly], "en-US")}, {"manifest_rows", Text.From(Receipt[rows][manifest], "en-US")},
        {"accounting", Receipt[accounting]}, {"freshness", "saved-snapshot-not-live; receive/refresh time is not source freshness"},
        {"comparison_units", "saved percentage values and percentage-point differences; repeated pair counts/differences must not be summed"},
        {"refresh_hash_check", Receipt[refreshHashCheck]}, {"windows_excel_refresh", Receipt[windowsExcelRefresh]}
    })
in
    [weekly=weekly, manifest=manifest, receipt=receipt, forwardMetadata=forwardMetadata]
