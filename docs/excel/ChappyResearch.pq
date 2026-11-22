// Separate blank query: ChappyResearch. Replace only Root and the external pin.
// The offline receiver verifies SHA256 before copying. This query does not hash bytes
// or authenticate GitHub; it checks receipt/status identity, sizes and schema.
// Revalidate to a new directory before refresh after local file changes.
let
    Root = "SET_VERIFIED_RESEARCH_DIRECTORY",
    ExpectedStatusSha256 = "SET_TRUSTED_RESEARCH_STATUS_SHA256",
    Repository = "takechanman12250711-oss/chappy-boatrace-ai",
    LegacyContract = "excel-research-ledger-v1-prototype",
    V2Contract = "excel-research-ledger-v2-saved-same-stake",
    Fail = (message as text) as any => error Error.Record("ChappyResearchImport", message, null),
    Require = (condition as logical, message as text, value as any) as any => if condition then value else Fail(message),
    IsHash = (value as any) as logical => Value.Is(value, type text) and Text.Length(value) = 64 and Text.Select(value, {"0".."9"} & {"a".."f"}) = value,
    Join = (leaf as text) as text => Text.TrimEnd(Root, {"\", "/"}) & "\" & leaf,
    ReadJson = (leaf as text) as any => Json.Document(Binary.Buffer(File.Contents(Join(leaf)))),
    ReceiptRaw = ReadJson("receipt.json"),
    Contract = Require(List.Contains({LegacyContract, V2Contract}, ReceiptRaw[producerContract]),
        "Unsupported declared research contract; do not infer a version from files.", ReceiptRaw[producerContract]),
    IsV2 = Contract = V2Contract,
    Receipt = Require(IsHash(ExpectedStatusSha256) and ReceiptRaw[version] = (if IsV2 then "chappy-research-receipt-v2" else "chappy-research-receipt-v1") and
        ReceiptRaw[status] = "complete" and ReceiptRaw[sourceRepository] = Repository and ReceiptRaw[producerContract] = Contract and
        ReceiptRaw[statusSha256] = ExpectedStatusSha256 and
        List.Sort(Record.FieldNames(ReceiptRaw[files])) = (if IsV2 then {"README.txt","SHA256SUMS","manifest.csv","research-ledger.csv","same-stake-ledger.csv","status.json"} else {"README.txt","SHA256SUMS","manifest.csv","research-ledger.csv","status.json"}) and ReceiptRaw[rows][research] > 0 and ReceiptRaw[rows][research] <= 1000 and
        ReceiptRaw[rows][manifest] = (if IsV2 then 14 else 12) and ReceiptRaw[validation][externalStatusAndIdentityPins] = true and
        (if IsV2 then ReceiptRaw[validation][allSixFilesSha256] = true and ReceiptRaw[rows][sameStake] = 6 else ReceiptRaw[validation][allFiveFilesSha256] = true) and ReceiptRaw[validation][savedRowsAndManifestProjection] = true and
        ReceiptRaw[validation][originalInputFilesRead] = false and ReceiptRaw[validation][sourceFilesWritten] = false and
        ReceiptRaw[accounting] = "saved-research-status-not-model-or-actual-purchase-settlement",
        "A complete, externally pinned research receipt is required. Do not mix prediction or weekly batches.", ReceiptRaw),
    StatusBytes = Binary.Buffer(File.Contents(Join("status.json"))),
    StatusSized = Require(Binary.Length(StatusBytes) = Receipt[files][#"status.json"][bytes] and
        Receipt[files][#"status.json"][sha256] = ExpectedStatusSha256,
        "Status size or declared fingerprint differs from the research receipt.", StatusBytes),
    StatusRaw = Json.Document(StatusSized),
    Status = Require(StatusRaw[version] = Contract and StatusRaw[status] = "complete" and StatusRaw[csvGenerated] = true and
        StatusRaw[sourceRepository] = Repository and
        List.Sort(Record.FieldNames(StatusRaw[files])) = (if IsV2 then {"manifest.csv","research-ledger.csv","same-stake-ledger.csv"} else {"manifest.csv","research-ledger.csv"}) and StatusRaw[rows] = Receipt[rows][research] and StatusRaw[readRef] = Receipt[readRef] and
        StatusRaw[readCommittedAtUtc] = Receipt[readCommittedAtUtc] and StatusRaw[code][ref] = Receipt[producerCodeRef] and
        StatusRaw[exportedAtUtc] = Receipt[producerExportedAtUtc] and
        (if IsV2 then StatusRaw[sameStakeRows] = 6 and StatusRaw[validation][savedSameStakeProjection] = true else true) and
        StatusRaw[reportGenerationCommit] = null and StatusRaw[reportGenerationRun] = null,
        "The research status and received snapshot identity differ.", StatusRaw),
    IntegerValue = (value as nullable text) as nullable number =>
        if value = null then null else let number = Number.FromText(value, "en-US") in
            if not Number.IsNaN(number) and number <> #infinity and number <> -#infinity and
                Number.RoundTowardZero(number) = number and number >= 0 and number <= 9007199254740991 then Int64.From(number)
            else Fail("Invalid nonnegative safe count; do not round saved values."),
    SignedIntegerValue = (value as nullable text) as nullable number =>
        if value = null then null else let number = Number.FromText(value, "en-US") in
            if not Number.IsNaN(number) and number <> #infinity and number <> -#infinity and
                Number.RoundTowardZero(number) = number and Number.Abs(number) <= 9007199254740991 then Int64.From(number)
            else Fail("Invalid signed safe integer; preserve negative saved profits and deltas."),
    NumberValue = (value as nullable text) as nullable number =>
        if value = null then null else let number = Number.FromText(value, "en-US") in
            if not Number.IsNaN(number) and number <> #infinity and number <> -#infinity then number
            else Fail("Invalid saved percentage number; no percentage scaling is performed."),
    BooleanValue = (value as nullable text) as nullable logical =>
        if value = null then null else if value = "true" then true else if value = "false" then false else Fail("Invalid saved boolean."),
    ReadTable = (name as text, headers as list, integers as list, booleans as list, rowCount as number) as table =>
        let
            Descriptor = Record.Field(Status[files], name),
            ReceivedDescriptor = Record.Field(Receipt[files], name),
            Bytes = Binary.Buffer(File.Contents(Join(name))),
            Sized = Require(IsHash(Descriptor[sha256]) and Descriptor[sha256] = ReceivedDescriptor[sha256] and
                Descriptor[bytes] = ReceivedDescriptor[bytes] and Binary.Length(Bytes) = Descriptor[bytes],
                "CSV size or declared fingerprint differs; validate the research bundle again.", Bytes),
            Csv = Csv.Document(Sized, [Delimiter=",", Columns=List.Count(headers), Encoding=65001, QuoteStyle=QuoteStyle.Csv, ExtraValues=ExtraValues.Error]),
            Promoted = Table.PromoteHeaders(Csv, [PromoteAllScalars=true]),
            Schema = Require(Table.ColumnNames(Promoted) = headers and Table.RowCount(Promoted) = rowCount,
                "Research CSV schema or row count differs.", Promoted),
            TextOnly = Table.TransformColumnTypes(Schema, List.Transform(headers, each {_, type text}), "en-US"),
            Nullable = Table.TransformColumns(TextOnly, List.Transform(headers, (column) => {column, (value) => if value = "" then null else value, type nullable text})),
            Typed = Table.TransformColumns(Nullable,
                List.Transform(integers, each {_, IntegerValue, Int64.Type}) & List.Transform(booleans, each {_, BooleanValue, type nullable logical}))
        in Typed,
    research = ReadTable("research-ledger.csv", {"read_ref","read_ref_committed_at_utc","exported_at_utc","core_version","theory_id","builder","phase7_report_generated_at_utc","phase6_input_generated_at_utc","phase8_report_generated_at_utc","phase8_coverage_generated_at_utc","report_generation_commit_status","phase7_validation_status","phase7_decision_status","phase8_decision_status","blocker_code","production_adoption_status","candidate_adoption_status","phase7_next_allowed_action","phase8_next_action","phase7_candidate_present","phase7_candidate_id","phase8_candidate_present","candidate_id","candidate_fingerprint","fixed_definition","source_evidence_json","cohort_fingerprint","discovery_period_json","calendar_range_known","formal_evidence_count","validation_count","eligible_count","evidence_race_count","evidence_use_count","evidence_evaluated_count","evidence_formal_available","eligibility_state","eligibility_reason","handoff_production_adoption","handoff_automatic_production_change","handoff_json","phase7_approval_json","missing_evidence_json","action_scope","phase7_row_json","phase8_row_json"},
        {"formal_evidence_count","validation_count","eligible_count","evidence_race_count","evidence_use_count","evidence_evaluated_count"},
        {"phase7_candidate_present","phase8_candidate_present","calendar_range_known","evidence_formal_available","handoff_automatic_production_change"}, Receipt[rows][research]),
    manifest = ReadTable("manifest.csv", {"contract_version","source_repo","read_ref","read_ref_committed_at_utc","exported_at_utc","exporter_code_ref","exporter_code_status","exporter_sha256","row_kind","item_path","git_blob","sha256","bytes","row_count","report_generated_at_utc","phase6_input_generated_at_utc","coverage_generated_at_utc","report_generation_commit_status","details_json"}, {"bytes","row_count"}, {}, Receipt[rows][manifest]),
    sameStakeRaw = if IsV2 then ReadTable("same-stake-ledger.csv", {"read_ref","read_ref_committed_at_utc","exported_at_utc","source_path","source_git_blob","source_sha256","source_bytes","source_version","source_generated_at","source_activated_at","source_status","source_decision","cohort","arm","ticket_count","stake_per_ticket_yen","discovery_count","holdout_gate","settled_race_count","affected_race_count","hit_count","investment_yen","return_yen","rescue_count","lost_hit_count","saved_profit_yen","delta_hit_count","delta_return_yen","delta_rescue_count","delta_lost_hit_count","saved_hit_rate_pct","saved_roi_pct","delta_roi_pp","production_changed","production_a_unchanged","automatic_application","adoption_candidate","usable_for_prediction","actual_purchase","same_stake","same_ticket_count","phase7_reference_json","phase8_reference_json","source_candidate_b_json","source_methodology_json","source_cohort_json","calendar_range_status","accounting_basis","evidence_scope"},
        {"ticket_count","stake_per_ticket_yen","discovery_count","holdout_gate","settled_race_count","affected_race_count","hit_count","investment_yen","return_yen","rescue_count","lost_hit_count"}, {"production_changed","production_a_unchanged","automatic_application","adoption_candidate","usable_for_prediction","actual_purchase","same_stake","same_ticket_count"}, Receipt[rows][sameStake]) else null,
    sameStake = if IsV2 then Table.TransformColumns(sameStakeRaw,
        List.Transform({"saved_profit_yen","delta_hit_count","delta_return_yen","delta_rescue_count","delta_lost_hit_count"}, each {_, SignedIntegerValue, Int64.Type}) &
        List.Transform({"saved_hit_rate_pct","saved_roi_pct","delta_roi_pp"}, each {_, NumberValue, type nullable number})) else null,
    receipt = #table(type table [field=text, value=nullable text], {
        {"contract", Receipt[producerContract]}, {"source_repository", Receipt[sourceRepository]},
        {"external_status_sha256", Receipt[statusSha256]}, {"read_ref", Receipt[readRef]}, {"producer_code_ref", Receipt[producerCodeRef]},
        {"receiver_code_ref", Receipt[receiverCode][ref]}, {"read_committed_at_utc", Receipt[readCommittedAtUtc]},
        {"producer_exported_at_utc", Receipt[producerExportedAtUtc]}, {"received_at_utc", Receipt[receivedAtUtc]},
        {"phase7_report_generated_at", Receipt[reportTimes][phase7GeneratedAt]}, {"phase6_input_generated_at", Receipt[reportTimes][phase6InputGeneratedAt]},
        {"phase8_report_generated_at", Receipt[reportTimes][phase8GeneratedAt]}, {"phase8_coverage_generated_at", Receipt[reportTimes][phase8CoverageGeneratedAt]},
        {"research_rows", Text.From(Receipt[rows][research], "en-US")}, {"manifest_rows", Text.From(Receipt[rows][manifest], "en-US")},
        {"accounting", Receipt[accounting]}, {"freshness", "saved-snapshot-not-live; receive/refresh time is not source freshness"},
        {"saved_adoption", "Historical ADOPTED and nested STOP are separate saved stages; neither executes an operation."},
        {"trust_boundary", Receipt[trustBoundary]}, {"refresh_hash_check", Receipt[refreshHashCheck]}, {"windows_excel_refresh", Receipt[windowsExcelRefresh]}
    })
in
    if IsV2 then [research=research, manifest=manifest, sameStake=sameStake, receipt=receipt]
    else [research=research, manifest=manifest, receipt=receipt]
