// Studionet (fee-enabled, gasless for the caller) reference run.
// Studio returns the full per-category fee accounting, so it is the ground truth
// for "what did each category consume and refund".  Costs nothing.
//
//   node live/studio_matrix.mjs submit    -> results/.studio_state.json
//   node live/studio_matrix.mjs collect   -> results/studio_matrix.json, fee-profile.studio.json
import fs from 'fs';
import { createAccount, generatePrivateKey } from 'genlayer-js';
import { studioClient, J, sleep } from './lib.mjs';
import { WEB_URL } from './cases.mjs';

const RES = new URL('../results/', import.meta.url).pathname;
const STATE = RES + '.studio_state.json';
const CODE = fs.readFileSync(new URL('../contracts/fee_probe.py', import.meta.url), 'utf8');
const mode = process.argv[2] || 'submit';

async function retry(fn, n = 5) {
  for (let i = 0; ; i++) { try { return await fn(); } catch (e) { if (i >= n) throw e; await sleep(2000 * (i + 1)); } }
}

if (mode === 'submit') {
  const account = createAccount(generatePrivateKey());
  const c = studioClient(account);
  const policy = await c.getCurrentFeePolicy();
  const dep = await c.estimateTransactionFees({ appealRounds: 0n, rotations: [1n] });
  const deployHash = await c.deployContract({ code: CODE, args: ['studio'], fees: { distribution: dep.distribution, feeValue: dep.feeValue } });
  const d = await c.waitForTransactionReceipt({ hash: deployHash, waitUntil: 'decided', retries: 120, interval: 3000 });
  const contract = d.data?.contract_address || d.txDataDecoded?.contractAddress;
  const plan = [
    ['S01', 'set_small', ['hello']], ['S02', 'set_blob', [1000]], ['S03', 'set_blob', [15000]],
    ['S04', 'llm_word', []], ['S05', 'web_len', [WEB_URL]], ['S06', 'fail', []],
    ['S07', 'ping', [contract]], ['S08', 'ping', [contract], { totalMessageFees: 0n }],
  ];
  const txs = [{ id: 'S00', method: 'deploy', hash: deployHash, feeValue: dep.feeValue, distribution: dep.distribution }];
  for (const [id, method, args, override] of plan) {
    const write = { address: contract, functionName: method, args };
    let est, estErr = null;
    try { est = await retry(() => c.estimateTransactionFeesForWrite({ ...write, appealRounds: 0n, rotations: [1n] }), 1); }
    catch (e) { estErr = String(e.message).slice(0, 300); est = await c.estimateTransactionFees({ appealRounds: 0n, rotations: [1n] }); }
    let dist = est.distribution, feeValue = est.feeValue;
    if (override) {
      const o = await c.estimateTransactionFees({ appealRounds: 0n, rotations: [1n], executionBudgetPerRound: est.distribution.executionBudgetPerRound, ...override });
      dist = o.distribution; feeValue = o.feeValue;
    }
    let hash = null, submitErr = null;
    try { hash = await c.writeContract({ ...write, fees: { distribution: dist, feeValue, messageAllocations: override ? undefined : est.messageAllocations } }); }
    catch (e) { submitErr = String(e.message).slice(0, 400); }
    txs.push({ id, method, args, hash, feeValue, distribution: dist, observed: est.observed ?? null, estimateError: estErr, submitError: submitErr });
    console.log(id, method, hash || submitErr, estErr ? 'EST-ERR ' + estErr.slice(0, 120) : 'est ok');
    fs.writeFileSync(STATE, J({ policy, contract, account: account.address, submittedAt: new Date().toISOString(), txs }, 1));
  }
}

if (mode === 'collect') {
  const st = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const c = studioClient(createAccount(generatePrivateKey()));
  const rows = [];
  for (const t of st.txs) {
    if (!t.hash) { rows.push({ ...t, status: 'not-submitted' }); continue; }
    const tx = await retry(() => c.getTransaction({ hash: t.hash }));
    const fa = tx.data?.fee_accounting || {};
    rows.push({
      id: t.id, method: t.method, args: t.args, hash: t.hash, status: tx.statusName, result: tx.txExecutionResultName,
      feeValue: String(t.feeValue), settlement: fa.status, settlement_reason: fa.settlement_reason ?? null,
      execution_budget_per_round: t.distribution.executionBudgetPerRound ?? null, total_message_fees: t.distribution.totalMessageFees ?? null,
      primary_fee_spent: String(fa.primary_fee_spent ?? ''), execution_fee_consumed: String(fa.execution_fee_consumed ?? ''),
      time_unit_overlay_spent: String(fa.time_unit_overlay_spent ?? ''), message_fee_consumed: String(fa.message_fee_consumed ?? ''),
      primary_fee_refunded: String(fa.primary_fee_refunded ?? ''), message_fee_refunded: String(fa.message_fee_refunded ?? ''),
      storage_fee_dust_refunded: String(fa.storage_fee_dust_refunded ?? ''), total_refunded: String(fa.total_refunded ?? ''),
      execution_buckets: fa.execution_fee_consumed_buckets ?? null, genvm_buckets: fa.genvm_fee_consumed_buckets ?? null,
      observed: t.observed, estimateError: t.estimateError, submitError: t.submitError,
    });
  }
  fs.writeFileSync(RES + 'studio_matrix.json', J({ network: 'studionet', policy: st.policy, contract: st.contract, collectedAt: new Date().toISOString(), rows }, 1));
  for (const r of rows) console.log(r.id, r.method, r.status, r.result, r.settlement, 'spent', r.primary_fee_spent, 'refund', r.total_refunded);
  // build a developer fee profile in the documented shape from the measured runs (1.25 headroom)
  const H = (v) => ((BigInt(v || 0) * 125n + 99n) / 100n).toString();
  const prof = { version: 1, network: 'studionet', measuredAt: new Date().toISOString(), source: 'clarke-fee-tests studio_matrix (genlayer-js estimateTransactionFeesForWrite observed usage)', deploy: { leaderTimeunitsAllocation: '125', validatorTimeunitsAllocation: '250', executionBudgetPerRound: H(rows[0].execution_fee_consumed), totalMessageFees: '0', rotationsPerRound: '1' }, methods: {} };
  for (const r of rows.slice(1)) {
    if (r.id === 'S08') continue;
    const cur = prof.methods[r.method] || { executionBudgetPerRound: '0', totalMessageFees: '0' };
    const exec = BigInt(r.observed?.recommendedExecutionBudgetPerRound ?? r.execution_fee_consumed ?? 0);
    const msg = BigInt(r.observed?.recommendedTotalMessageFees ?? 0);
    prof.methods[r.method] = { leaderTimeunitsAllocation: '125', validatorTimeunitsAllocation: '250', executionBudgetPerRound: (exec > BigInt(cur.executionBudgetPerRound) ? exec : BigInt(cur.executionBudgetPerRound)).toString(), totalMessageFees: (msg > BigInt(cur.totalMessageFees) ? msg : BigInt(cur.totalMessageFees)).toString(), rotationsPerRound: '1' };
  }
  fs.writeFileSync(new URL('../fee-profile.studio.json', import.meta.url), JSON.stringify(prof, null, 2));
}
