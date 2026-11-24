'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { savedRescueProof } = require('../js/forecast-reader-contract');
const { requireExhibition } = require('./note-exhibition');

const researchId = 'four-kado-alternate-head-forward-v1';
const rescueKind = 'fourKadoEscapeRescueFixed5';
const protectedCategories = new Set(['本線', '本命', '流し', 'フォーメーション', 'main', 'flow', 'nagashi']);
const alternateSources = new Set(['race-flow-attack-scenario', 'preserved-alternate-attack-scenario']);
const hex64 = /^[a-f0-9]{64}$/;
const hex40 = /^[a-f0-9]{40}$/;
const sha256 = value => createHash('sha256').update(value).digest('hex');
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const pair = ticket => ticket.slice(0, 3);
const timestamp = value => typeof value === 'string' ? Date.parse(value) : NaN;
const ticketList = rows => Array.isArray(rows) ? rows.map(row => typeof row === 'string' ? row : row?.ticket) : null;
const has = (values, value) => Array.isArray(values) && values.includes(value);
const numbers = [1, 2, 3, 4, 5, 6];
const isoDay = time => new Date(time + 9 * 60 * 60 * 1000).toISOString().slice(0, 10).replaceAll('-', '');

function protocolFor(date, { dryRun, env = process.env,
  filename = path.join(__dirname, '..', 'config/four-kado-head-forward-v1.json') } = {}) {
  const stageDirectory = env.FOUR_KADO_HEAD_FORWARD_STAGE;
  if (dryRun || env.GITHUB_REF !== 'refs/heads/main' || !stageDirectory || !hex40.test(env.GITHUB_SHA || '') ||
      !/^202612(?:0[3-9]|1[0-6])$/.test(date || '')) return null;
  const bytes = fs.readFileSync(filename);
  const protocol = JSON.parse(bytes);
  const registeredAt = timestamp(protocol.registeredAt);
  if (protocol.schemaVersion !== 1 || protocol.researchId !== researchId || protocol.adoptionGate !== null ||
      protocol.window?.startDate !== '20261203' || protocol.window?.endDate !== '20261217' ||
      !Number.isFinite(registeredAt) || registeredAt >= Date.parse('2026-12-03T00:00:00+09:00')) {
    throw new Error('invalid-four-kado-head-registration');
  }
  return { protocolSha256: sha256(bytes), registeredAt, sourceCommit: env.GITHUB_SHA, stageDirectory };
}

function verifiedConditions(conditions, exhibitionSnapshot, selectedAt) {
  if (conditions?.source !== 'boatrace-official' || conditions.sourceTiming !== 'pre_deadline' ||
      conditions.officialResultUsed !== false || !(timestamp(conditions.sourceFetchedAt) <= selectedAt) ||
      !Array.isArray(conditions.boats) || conditions.boats.length !== 6 ||
      !Array.isArray(exhibitionSnapshot?.startExhibition) || exhibitionSnapshot.startExhibition.length !== 6) return null;
  const courses = {};
  const racers = {};
  for (const boat of conditions.boats) {
    const boatNo = Number(boat?.boatNo);
    const course = Number(boat?.course);
    const registration = String(boat?.registerNo || '');
    const mapped = exhibitionSnapshot.startExhibition.find(entry => Number(entry?.boat) === boatNo);
    if (!numbers.includes(boatNo) || !numbers.includes(course) || Object.hasOwn(courses, boatNo) ||
        boat.courseOfficial !== true || boat.courseMappingSource !== 'official-start-image' ||
        mapped?.mappingSource !== 'official-start-image' || Number(mapped.course) !== course || !/^\d{4}$/.test(registration)) return null;
    courses[boatNo] = course;
    racers[boatNo] = registration;
  }
  if (new Set(Object.values(courses)).size !== 6 || new Set(Object.values(racers)).size !== 6) return null;
  return { sourceFetchedAt: conditions.sourceFetchedAt, courses, racers };
}

function qualifiedBranch(branch) {
  return branch?.kind === 'independent-scenario' && branch.qualified === true &&
    Array.isArray(branch.evidenceChecks) && branch.evidenceChecks.every(check => check?.required !== true || check.matched === true);
}

function selectedBranch(observation, branch) {
  return observation?.ticket === branch.ticket && observation.stage === 'selection' && observation.valid === true &&
    observation.purchaseEligible === true && observation.expansionEligible === true &&
    ['inputBranchIds', 'validBranchIds', 'validPurchaseBranchIds', 'validIndependentBranchIds']
      .every(name => has(observation[name], branch.id)) && has(observation.validScenarioIds, branch.scenarioId);
}

function alternateEvidence(validation, decisions, original, course) {
  const [head, second, third] = original.split('-').map(Number);
  const floor = [2, 5, 6].includes(course) ? 80 : 65;
  const positions = [
    ['alternate-head-attack', head, ['alternate-head']],
    ['second-partner-hold', second, ['hold']],
    ['third-partner', third, ['pickup', 'hold']],
  ];
  for (const branch of validation.branches) {
    if (!qualifiedBranch(branch) || branch.ticket !== original || !alternateSources.has(branch.source) ||
        branch.scenarioId !== `independent:${head}` || !Number.isFinite(branch.priorityScore) || branch.priorityScore < floor ||
        !branch.roles?.some(role => role.role === 'alternate-head' && role.boatNo === head && has(role.eligiblePositions, 1)) ||
        !positions.every(([key, boat, roles]) => branch.evidenceChecks.some(check => check?.key === key && check.boatNo === boat &&
          roles.includes(check.role) && check.matched === true && check.required === true && typeof check.source === 'string' && check.source.length)) ||
        !decisions.some(row => row?.ticket === original && row.selected === true &&
          row.reasonCode === 'INDEPENDENT_SCENARIO' && has(row.branchIds, branch.id))) continue;
    const observation = validation.observations.find(item => selectedBranch(item, branch) &&
      Number.isFinite(item.priorityScore) && item.priorityScore >= floor &&
      item.coverage?.some(claim => claim.branchId === branch.id && claim.position === 1 &&
        claim.boatNo === head && claim.role === 'alternate-head'));
    if (observation) return {
      branchId: branch.id, scenario: branch.scenarioId, source: branch.source, course, floor,
      branchPriority: branch.priorityScore, observedPriority: observation.priorityScore,
      roleEvidence: structuredClone(branch.evidenceChecks.filter(check => positions.some(([key]) => key === check?.key))),
    };
  }
  return null;
}

function safeDonor(rows, proof, validation) {
  const donors = [];
  rows.forEach((row, index) => {
    if (index === proof.meta.index || row.selectionTier !== '展開追加' || row.source !== 'race-flow-phase-continuation' ||
        row.preservationRequired !== false || row.purchaseEligible !== true || row.expansionEligible !== true ||
        row.evidenceQualified !== true || !Number.isFinite(row.priorityScore) || ['1-2-3', '1-2-4'].includes(row.ticket) ||
        [row.category, row.displayCategory, row.sourceCategory, ...(row.categories || [])].some(name => protectedCategories.has(name)) ||
        proof.after.filter(ticket => pair(ticket) === pair(row.ticket)).length < 2) return;
    const branch = validation.branches.find(candidate => qualifiedBranch(candidate) && candidate.ticket === row.ticket &&
      candidate.source === 'race-flow-phase-continuation' && has(row.validIndependentBranchIds, candidate.id) &&
      has(row.validPurchaseBranchIds, candidate.id) &&
      validation.observations.some(observation => selectedBranch(observation, candidate)));
    if (branch) donors.push({ ticket: row.ticket, index, priority: row.priorityScore, branchId: branch.id });
  });
  return donors.sort((left, right) => left.priority - right.priority || right.index - left.index)[0] || null;
}

function chooseCandidate(main, conditions, selection, proof) {
  const current = proof.after;
  const removedTicket = proof.meta.replacedTicket;
  const rescueTicket = proof.meta.ticket;
  const decision = { code: 'original-head-still-present', rescueTicket, removedTicket, donorTicket: null, alternateEvidence: null };
  if (current.some(ticket => ticket[0] === removedTicket[0])) return { candidate: current, decision };
  if (main.type !== 'fourAttack' || Number(main.attackerCourse) !== 4 || conditions.courses[main.headBoatNo] !== 4 ||
      conditions.courses[1] !== 1 || Number(removedTicket[0]) === Number(main.headBoatNo)) {
    decision.code = 'official-course-or-independent-head';
    return { candidate: current, decision };
  }
  const validation = selection.candidateValidationEvidence;
  const alternate = alternateEvidence(validation, selection.candidateDecisions, removedTicket, conditions.courses[removedTicket[0]]);
  if (!alternate) {
    decision.code = 'unchanged-original-head-evidence';
    return { candidate: current, decision };
  }
  decision.alternateEvidence = alternate;
  const donor = safeDonor(selection.tickets, proof, validation);
  if (!donor) {
    decision.code = 'no-safe-donor';
    return { candidate: current, decision };
  }
  const candidate = [...proof.before.filter(ticket => ticket !== donor.ticket), rescueTicket];
  const retained = new Set(candidate.map(pair));
  if (candidate.length !== current.length || new Set(candidate).size !== current.length ||
      candidate.filter(ticket => !current.includes(ticket)).length !== 1 ||
      current.filter(ticket => !candidate.includes(ticket)).length !== 1 ||
      ![...proof.before, ...current].every(ticket => retained.has(pair(ticket))) ||
      !equal(candidate.filter(ticket => ticket !== removedTicket), current.filter(ticket => ticket !== donor.ticket))) {
    throw new Error('four-kado-head-protection-invariant');
  }
  return { candidate, decision: { ...decision, code: 'one-safe-swap-retaining-rescue', donorTicket: donor.ticket } };
}

function arm(tickets) {
  return { tickets, points: tickets.length, sha256: sha256(JSON.stringify(tickets)) };
}

function scenarioIdentity(main, fallback) {
  return {
    type: main?.type || '',
    label: main?.label || '',
    attackerCourse: Number(main?.attackerCourse ?? fallback?.attackerCourse ?? fallback?.attacker) || null,
    headBoatNo: Number(main?.headBoatNo ?? main?.attackerBoatNo ?? fallback?.headBoatNo ?? fallback?.attackerBoatNo) || null,
  };
}

function captureLive({ protocol, record, prediction, baseline, selection, conditions }) {
  if (!protocol || selection?.status !== 'selected' || !selection.expansionSummary?.[rescueKind] ||
      !Array.isArray(selection.candidateDecisions) || !Array.isArray(selection.tickets)) return null;
  const validation = selection.candidateValidationEvidence;
  const observedMain = selection.verificationEvidence?.mainScenario;
  if (validation?.version !== 'candidate-validation-evidence-v1' || validation.status !== 'captured' ||
      validation.resultUsedForGeneration !== false || Object.hasOwn(validation, 'diagnostic') ||
      observedMain?.label !== '4カド攻め') return null;
  const selectedAt = timestamp(record.selectedAt);
  const deadline = timestamp(record.deadlineAt);
  const review = record.reviewEvidence;
  if (!(protocol.registeredAt < selectedAt && selectedAt < deadline && isoDay(deadline) === record.date) ||
      record.raceKey !== `${record.date}-${record.jcd}-${record.raceNo}` ||
      !/^\d{8}-(?:0[1-9]|1\d|2[0-4])-(?:[1-9]|1[0-2])$/.test(record.raceKey) ||
      review?.version !== 'race-review-evidence-v1' || !hex64.test(review.method || '') ||
      review.predictionMode !== 'server_pre_deadline' || review.officialResultUsedForPrediction !== false ||
      prediction?.predictionMode !== 'server_pre_deadline' || prediction.officialResultUsedForPrediction !== false) return null;
  requireExhibition(record);
  const official = verifiedConditions(conditions, record.exhibitionSnapshot, selectedAt);
  if (!official || !equal(ticketList(baseline), ticketList(selection.tickets))) return null;
  const proof = savedRescueProof({ prediction, selection, finalRows: selection.tickets, copies: [baseline] });
  if (!proof || proof.kind !== rescueKind) return null;
  const execution = selection.candidatePromotionExecution;
  if (execution != null && !equal(execution.selectorFinalTickets, proof.before)) return null;
  // The live selector itself leaves attackerCourse to the collector's AI scenario fallback.
  const main = scenarioIdentity(observedMain, prediction.aiCore?.raceScenarios?.mainScenario);
  const { candidate, decision } = chooseCandidate(main, official, selection, proof);
  return {
    schemaVersion: 1, researchId, protocolSha256: protocol.protocolSha256, raceKey: record.raceKey,
    date: record.date, method: review.method, selectedAt: record.selectedAt, deadlineAt: record.deadlineAt,
    conditions: official, arms: { A: arm(proof.after), C: arm(candidate) }, decision,
    selector: {
      source: 'live-wrapped-selection-pre-rescue', beforeTickets: proof.before,
      validationSha256: sha256(JSON.stringify(validation)), executionPresent: execution != null, mainScenario: main,
    },
    officialResultRead: false, oddsUsed: false, usableForPrediction: false, automaticApplication: false,
  };
}

function stageCapture(snapshot, { protocol, saved, record, baseline, article, now = Date.now }) {
  if (!snapshot || !protocol || saved?.status !== 'saved' || !hex64.test(saved.sha256 || '')) return null;
  const captureTime = now();
  const audit = record.note?.audit;
  const auditTime = timestamp(audit?.auditedAt);
  const selected = timestamp(snapshot.selectedAt);
  if (audit?.contentReady !== true || audit.raceKey !== snapshot.raceKey ||
      !(selected <= auditTime && auditTime <= captureTime && captureTime < timestamp(snapshot.deadlineAt))) return null;
  const notePath = saved.path?.split(path.sep).join('/');
  const expectedPath = `data/note-drafts/${snapshot.date}/${snapshot.raceKey}-${saved.sha256}.json`;
  const current = snapshot.arms.A.tickets;
  if (notePath !== expectedPath || record.raceKey !== snapshot.raceKey ||
      record.selectedAt !== snapshot.selectedAt || record.deadlineAt !== snapshot.deadlineAt ||
      record.reviewEvidence?.method !== snapshot.method ||
      ![baseline, article?.practicalTickets, record.prediction?.practicalTickets]
        .every(rows => equal(ticketList(rows), current)) ||
      !equal(scenarioIdentity(record.prediction?.verificationEvidence?.mainScenario), snapshot.selector.mainScenario) ||
      !equal(verifiedConditions(record.prediction?.preRaceConditions, record.exhibitionSnapshot, selected), snapshot.conditions)) return null;
  const legacy = record.practicalSelectionEvidence?.candidateValidationEvidence?.diagnostic?.originalGeneratorSnapshot;
  const document = {
    ...snapshot, auditedAt: audit.auditedAt, capturedAt: new Date(captureTime).toISOString(),
    note: { path: notePath, sha256: saved.sha256, sourceCommit: protocol.sourceCommit },
    selector: { ...snapshot.selector, ...(legacy ? { projectedSha256: sha256(JSON.stringify(legacy)) } : {}) },
  };
  const bytes = `${JSON.stringify(document, null, 2)}\n`;
  const directory = protocol.stageDirectory;
  const destination = path.join(directory, `${document.raceKey}-${sha256(bytes)}.json`);
  fs.mkdirSync(directory, { recursive: true });
  const temporary = path.join(directory, `.${document.raceKey}-${randomUUID()}.tmp`);
  let ownsTemporary = false;
  try {
    const fd = fs.openSync(temporary, 'wx', 0o600);
    ownsTemporary = true;
    try {
      fs.writeFileSync(fd, bytes, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.linkSync(temporary, destination);
    } catch (error) {
      if (error.code !== 'EEXIST' || !fs.lstatSync(destination).isFile() || fs.readFileSync(destination, 'utf8') !== bytes) throw error;
    }
  } finally {
    if (ownsTemporary) fs.unlinkSync(temporary);
  }
  return destination;
}

module.exports = { protocolFor, captureLive, stageCapture };
