// Paste as the blank query ChappyBatch; replace only these two parameters.
// Receiver SHA256 validation is external. This M query does not implement SHA256.
let
    Root = "SET_RECEIVER_ROOT",
    ExpectedStatusSha256 = "SET_TRUSTED_STATUS_SHA256",
    Repository = "takechanman12250711-oss/chappy-boatrace-ai",
    Fail = (message as text) as any => error Error.Record("ChappyCsvImport", message, null),
    Require = (condition as logical, message as text, value as any) as any => if condition then value else Fail(message),
    IsHash = (value as any) as logical => Value.Is(value, type text) and Text.Length(value) = 64 and Text.Select(value, {"0".."9"} & {"a".."f"}) = value,
    Join = (base as text, leaf as text) as text => Text.TrimEnd(base, {"\", "/"}) & "\" & leaf,
    ReadJson = (file as text) as any => Json.Document(Binary.Buffer(File.Contents(file))),
    Marker = ReadJson(Join(Root, ".chappy-excel-root.json")),
    Pointer = ReadJson(Join(Root, "current.json")),
    Pinned = Require(
        Marker[version] = "chappy-excel-root-v1" and Marker[sourceRepository] = Repository and
        IsHash(ExpectedStatusSha256) and Pointer[version] = "chappy-excel-current-v1" and
        Pointer[sourceRepository] = Repository and Pointer[batchId] = ExpectedStatusSha256 and
        Pointer[statusSha256] = ExpectedStatusSha256,
        "Root/current differs from the explicitly pinned received batch. Do not fall back to another date/run.", Pointer),
    Batch = Join(Join(Root, "batches"), Pinned[batchId]),
    ReceiptRaw = ReadJson(Join(Batch, "receipt.json")),
    Receipt = Require(
        ReceiptRaw[version] = "chappy-excel-receipt-v1" and ReceiptRaw[batchId] = Pinned[batchId] and
        ReceiptRaw[statusSha256] = ExpectedStatusSha256 and ReceiptRaw[sourceRepository] = Repository and
        ReceiptRaw[sourceRef] = Pinned[sourceRef] and ReceiptRaw[codeRef] = Pinned[codeRef] and
        ReceiptRaw[targetDate] = Pinned[targetDate] and ReceiptRaw[run][id] = Pinned[run][id] and
        ReceiptRaw[run][attempt] = Pinned[run][attempt] and ReceiptRaw[receivedAtUtc] = Pinned[receivedAtUtc],
        "The local receipt and pointer differ.", ReceiptRaw),
    StatusRaw = ReadJson(Join(Batch, "status.json")),
    Status = Require(
        StatusRaw[version] = "excel-csv-artifact-v1" and StatusRaw[status] = "complete" and StatusRaw[csvGenerated] = true and
        StatusRaw[sourceRepository] = Repository and StatusRaw[sourceRef] = Receipt[sourceRef] and
        StatusRaw[targetDate] = Receipt[targetDate] and StatusRaw[run][id] = Receipt[run][id] and
        StatusRaw[run][attempt] = Receipt[run][attempt] and StatusRaw[wrapperCode][codeCommit] = Receipt[codeRef] and
        StatusRaw[export][exporterCodeSha] = Receipt[codeRef] and StatusRaw[export][exportedAt] = Receipt[exportedAtUtc],
        "The producer status and received identity differ.", StatusRaw),
    NumberValue = (value as nullable text) as nullable number => if value = null then null else Number.FromText(value, "en-US"),
    IntegerValue = (value as nullable text) as nullable number =>
        if value = null then null else let number = NumberValue(value) in
            if Number.RoundTowardZero(number) = number and Number.Abs(number) <= 9007199254740991 then Int64.From(number) else Fail("Invalid integer; do not round a source value."),
    BooleanValue = (value as nullable text) as nullable logical =>
        if value = null then null else if value = "true" then true else if value = "false" then false else Fail("Invalid boolean; do not coerce 0/1."),
    ReadTable = (name as text, headers as list, integers as list, numbers as list, booleans as list) as table =>
        let
            Descriptor = Record.Field(Status[export][files], name & ".csv"),
            ReceivedDescriptor = Record.Field(Receipt[files], name & ".csv"),
            Bytes = Binary.Buffer(File.Contents(Join(Batch, name & ".csv"))),
            Sized = Require(IsHash(Descriptor[sha256]) and Descriptor[sha256] = ReceivedDescriptor[sha256] and
                Descriptor[bytes] = ReceivedDescriptor[bytes] and Binary.Length(Bytes) = Descriptor[bytes], "CSV size/declared fingerprint differs; run the receiver again.", Bytes),
            Csv = Csv.Document(Sized, [Delimiter=",", Columns=List.Count(headers), Encoding=65001, QuoteStyle=QuoteStyle.Csv, ExtraValues=ExtraValues.Error]),
            Promoted = Table.PromoteHeaders(Csv, [PromoteAllScalars=true]),
            Schema = Require(Table.ColumnNames(Promoted) = headers and Table.RowCount(Promoted) = Record.Field(Receipt[rows], name), "CSV schema/row count differs.", Promoted),
            TextOnly = Table.TransformColumnTypes(Schema, List.Transform(headers, each {_, type text}), "en-US"),
            Nullable = Table.TransformColumns(TextOnly, List.Transform(headers, (column) => {column, (value) => if value = "" then null else value, type nullable text})),
            Typed = Table.TransformColumns(Nullable,
                List.Transform(integers, each {_, IntegerValue, Int64.Type}) &
                List.Transform(numbers, each {_, NumberValue, type nullable number}) &
                List.Transform(booleans, each {_, BooleanValue, type nullable logical}))
        in Typed,
    coverage = ReadTable("coverage", {"date","jcd","race_no","race_key","schedule_status","schedule_source","schedule_generated_at","snapshot_count","eligible_snapshot_count","canonical_snapshot_id","canonical_exclusion","before_saved","result_status","result_validation_status","result_reason","missing_reason"}, {"race_no","snapshot_count","eligible_snapshot_count"}, {}, {"before_saved"}),
    races = ReadTable("races", {"snapshot_id","race_key","date","jcd","race_no","source_collection","source_position","canonical","pre_deadline_eligible","exclusion_reason","generation_key","selected_at","source_fetched_at","deadline_at","official_source","result_status","result_validation_status","result_reason","official_trifecta","payout_yen_per_100","result_checked_at","result_url","legacy_ledger_basis_eligible","csv_analysis_eligible","ledger_ticket_count","accounting_kind","source_ref","prediction_source_sha256"}, {"race_no","source_position","ledger_ticket_count"}, {"payout_yen_per_100"}, {"canonical","pre_deadline_eligible","legacy_ledger_basis_eligible","csv_analysis_eligible"}),
    tickets = ReadTable("tickets", {"snapshot_id","race_key","source_field","original_position","original_category","original_role","original_ticket","original_ticket_sha256","csv_text_escaped","normalized_ticket","ticket_valid","odds","odds_source","odds_fetched_at","accounting_kind"}, {"original_position"}, {"odds"}, {"csv_text_escaped","ticket_valid"}),
    boats = ReadTable("boats", {"snapshot_id","race_key","source_position","boat_no","boat_no_raw","source_kind","course","course_official","avg_st","current_st","exhibition_st","exhibition_st_raw","exhibition_marker","exhibition_time","wind_speed","wave_height","water_temperature","tide_status","source_fetched_at","missing_reason"}, {"source_position"}, {"boat_no","course","avg_st","current_st","exhibition_st","exhibition_time","wind_speed","wave_height","water_temperature"}, {"course_official"}),
    manifest = ReadTable("manifest", {"contract_version","source_repo","source_ref","target_date","exported_at_utc","exporter_code_sha","exporter_code_status","exporter_sha256","population_id","row_kind","item_path","git_blob","sha256","bytes","generated_at","row_count","details_json"}, {"bytes","row_count"}, {}, {}),
    receipt = #table(type table [field=text, value=nullable text], {
        {"batch_id", Receipt[batchId]}, {"source_repository", Receipt[sourceRepository]},
        {"source_ref", Receipt[sourceRef]}, {"code_ref", Receipt[codeRef]}, {"target_date", Receipt[targetDate]},
        {"run_id", Receipt[run][id]}, {"run_attempt", Receipt[run][attempt]},
        {"producer_selected_at_utc", Status[selectedAtUtc]}, {"producer_completed_at_utc", Status[completedAtUtc]},
        {"exported_at_utc", Receipt[exportedAtUtc]}, {"received_at_utc", Receipt[receivedAtUtc]},
        {"external_status_sha256", Receipt[statusSha256]}, {"receiver_sha256", Receipt[receiverSha256]},
        {"prediction_source_sha256", Status[metadata][declaredSourceSha256]},
        {"coverage_rows", Text.From(Receipt[rows][coverage], "en-US")}, {"races_rows", Text.From(Receipt[rows][races], "en-US")},
        {"tickets_rows", Text.From(Receipt[rows][tickets], "en-US")}, {"boats_rows", Text.From(Receipt[rows][boats], "en-US")},
        {"manifest_rows", Text.From(Receipt[rows][manifest], "en-US")},
        {"source_generated_at", Status[metadata][generatedAt]}, {"source_updated_at", Status[metadata][sourceUpdatedAt]},
        {"refresh_hash_check", "Not performed in M. Receiver verified SHA256 before receipt; local modification remains outside this query's guarantee."},
        {"accounting", "model-input-not-actual-purchase"}
    })
in
    [coverage=coverage, races=races, tickets=tickets, boats=boats, manifest=manifest, receipt=receipt]
