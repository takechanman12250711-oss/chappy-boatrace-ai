'use strict';

const { createHash } = require('node:crypto');
const { savedRescueProof } = require('../js/forecast-reader-contract.js');

const VERSION = 'rescue-ticket-qualification-v1';
const sha256 = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const list = value => Array.isArray(value) ? value : [];
const roleKeys = ['branchId', 'evaluationId', 'boatNo', 'position', 'role'];

function selectionReferences(generator) {
  const branches = new Map(generator.branches.map((branch, index) => [branch?.id, { branch, index }]));
  if (branches.size !== generator.branches.length || branches.has(undefined)) throw Error('rescue_qualification_branch_identity');
  const tickets = new Map();
  for (const [observationIndex, observation] of generator.observations.entries()) {
    if (observation.stage !== 'selection' || observation.valid !== true || observation.purchaseEligible !== true) continue;
    const { ticket } = observation;
    const byTicket = tickets.get(ticket) || [];
    for (const branchId of new Set(list(observation.validPurchaseBranchIds))) {
      const entry = branches.get(branchId);
      const branch = entry?.branch;
      if (typeof branchId !== 'string' || !branchId || branch?.ticket !== ticket || branch.qualified !== true ||
          !list(observation.inputBranchIds).includes(branchId) || !list(observation.validBranchIds).includes(branchId) ||
          !Array.isArray(branch.evidenceChecks) || branch.evidenceChecks.some(check => !check || check.required === true && check.matched !== true)) continue;
      const roleClaimIndexes = list(observation.coverage).flatMap((claim, index) => {
        if (claim?.branchId !== branchId || ![1, 2, 3].includes(claim.position) ||
            claim.boatNo !== Number(ticket.split('-')[claim.position - 1]) || !list(branch.roles).some(role =>
              role && role.evaluationId === claim.evaluationId && role.boatNo === claim.boatNo && role.role === claim.role &&
              list(role.eligiblePositions).includes(claim.position))) return [];
        return [index];
      });
      byTicket.push({ observationIndex, branchId, branchIndex: entry.index, roleClaimIndexes });
    }
    tickets.set(ticket, byTicket);
  }
  return tickets;
}

function retainedReferences(finalRow, references, observations) {
  if (finalRow.purchaseEligible !== true) return [];
  const validIds = new Set(list(finalRow.validPurchaseBranchIds));
  const finalRoles = list(finalRow.coverage);
  return references.filter(ref => validIds.has(ref.branchId)).map(ref => ({ ...ref,
    roleClaimIndexes: ref.roleClaimIndexes.filter(index => {
      const claim = observations[ref.observationIndex].coverage[index];
      return finalRoles.some(saved => saved && roleKeys.every(key => saved[key] === claim[key]));
    }),
  }));
}

function capture({ record, article, baselinePracticalTickets }) {
  const prediction = record?.prediction;
  const evidence = record?.practicalSelectionEvidence;
  if (!evidence?.candidateValidationEvidence?.diagnostic || !Array.isArray(prediction?.practicalTickets)) return null;
  const finalRows = prediction.practicalTickets;
  const proof = savedRescueProof({ prediction, finalRows, record, evidence, copies: [baselinePracticalTickets, article?.practicalTickets] });
  if (!proof) return null;
  const generator = evidence.candidateValidationEvidence.diagnostic.originalGeneratorSnapshot;
  const references = selectionReferences(generator);
  const beforeSelection = ticket => references.get(ticket) || [];
  const { index, replacedTicket, ticket: rescueTicket, version } = proof.meta;
  const rows = finalRows.map((row, afterIndex) => {
    const { ticket } = row;
    const before = beforeSelection(ticket);
    if (afterIndex === index) {
      return { ticket, state: 'inserted-by-rescue', beforeIndex: null, afterIndex, beforeSelection: before, afterSelection: [] };
    }
    return { ticket, state: 'retained', beforeIndex: afterIndex, afterIndex, beforeSelection: before,
      afterSelection: retainedReferences(row, before, generator.observations) };
  });
  const removed = { ticket: replacedTicket, state: 'removed-by-rescue', beforeIndex: index, afterIndex: null,
    beforeSelection: beforeSelection(replacedTicket), afterSelection: [] };
  return { version: VERSION, purpose: 'diagnostic-only', raceKey: record.raceKey, selectedAt: record.selectedAt, deadlineAt: record.deadlineAt,
    method: record.reviewEvidence.method, generatorSha256: sha256(generator), finalTicketsSha256: sha256(proof.after),
    transformation: { kind: proof.kind, version, index, replacedTicket, rescueTicket, reason: proof.reason },
    rows, removed, resultUsedForGeneration: false, usableForPrediction: false, automaticApplication: false };
}

module.exports = { capture };
