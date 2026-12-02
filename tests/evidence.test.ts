import assert from 'node:assert/strict';
import test from 'node:test';
import { fixtureEvidence, hashReport, verifyReport } from '../app/evidence.ts';

test('accepts all three exact transfers', async () => {
  const evidence = await fixtureEvidence('accepted');
  assert.equal(evidence.decision.passed, true);
  assert.equal(evidence.decision.checks.length, 3);
  assert.equal(evidence.state, 'paid');
});

test('rejects a changed amount with exact reported and actual values', async () => {
  const evidence = await fixtureEvidence('rejected');
  const failure = evidence.decision.checks.find((check) => check.code === 'amount');
  assert.equal(evidence.decision.passed, false);
  assert.equal(evidence.state, 'refunded');
  assert.equal(failure?.reported?.amountRaw, '19400000');
  assert.equal(failure?.expected?.amountRaw, '18400000');
});

test('canonically hashes report order and rejects duplicate rows', async () => {
  const { report, chainId } = await fixtureEvidence('accepted');
  const input = { chainId, items: report };
  assert.equal(hashReport(input, report), hashReport(input, report.toReversed()));
  assert.throws(() => hashReport(input, [...report, report[0]]), /Duplicate/);
});

test('rejects a missing item and does not misreport an unavailable RPC as rejection', async () => {
  const { report, chainId } = await fixtureEvidence('accepted');
  const input = { chainId, items: report };
  const result = await verifyReport(input, report.slice(0, 2), async () => report);
  assert.equal(result.checks.find((check) => check.code === 'missing')?.expected?.txHash, report[2].txHash);
  await assert.rejects(verifyReport(input, report, async () => { throw new Error('RPC unavailable'); }), /RPC unavailable/);
  await assert.rejects(verifyReport(input, report, async () => report.slice(0, 2)), /source did not return/);
});
