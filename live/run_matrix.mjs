// Live fee-policy matrix on the Phase 3 consensus contracts (chain 4221).
//
//   node live/run_matrix.mjs submit  [--network clarke|bradbury] [--only W01,W02] [--contract 0x..]
//   node live/run_matrix.mjs collect [--network ...] [--finalize]
//
// Clarke is the default.  While Clarke has no active validators every submission
// reverts with TooFewValidatorsForAdmission before reaching the fee checks; the
// runner records that and stops unless --network bradbury is given (same chain,
// same GEN, same Phase 3 FeeManager parameters - see results/feemanager_parity.json).
//
// Keys: GL_PRIVATE_KEY, or GL_KEYSTORE + GL_KEYSTORE_PW_FILE.  Nothing is printed.
import fs from 'fs';
import { parseAbi } from 'viem';
import { createClient, encodeInternalMessageFeeParams, deriveInternalMessageCallKey } from 'genlayer-js';
import { testnetClarke, testnetBradbury } from 'genlayer-js/chains';
import { loadAccount, J, pc, EXPLORER, sleep } from './lib.mjs';
import { cases, PRESETS } from './cases.mjs';
import { revertData, decodeRevert } from './decode.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const mode = argv[0] || 'submit';
const netName = opt('--network', 'clarke');
const chain = netName === 'bradbury' ? testnetBradbury : testnetClarke;
const label = netName === 'bradbury' ? 'bradbury-phase3' : 'clarke';
const RES = new URL('../results/', import.meta.url).pathname;
const STATE = RES + `live_state.${label}.json`;
const CODE = fs.readFileSync(new URL('../contracts/fee_probe.py', import.meta.url), 'utf8');
const APPEAL_QUOTE_ABI = parseAbi(['function estimateLatestAppealCharge(bytes32 _txId) view returns (uint256 decisionId, uint256 bond, uint256 funding, uint256 appealDeadline)']);
const load = () => (fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { network: label, txs: [] });
const save = (s) => fs.writeFileSync(STATE, J(s, 1));

async function retry(fn, n = 6) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= n || !/rate limit|429|timeout|fetch failed|ECONNRESET/i.test(String(e?.message) + String(e?.details))) throw e;
      await sleep(3000 * (i + 1));
    }
  }
}

// Re-run a reverted EVM tx as eth_call at its parent block to recover the custom error.
async function replayRevert(evmHash) {
  try {
    const tx = await retry(() => pc.getTransaction({ hash: evmHash }));
    await pc.call({ account: tx.from, to: tx.to, data: tx.input, value: tx.value, gas: tx.gas, gasPrice: tx.gasPrice, blockNumber: tx.blockNumber - 1n });
    return { name: 'no-revert-on-replay' };
  } catch (e) { return decodeRevert(revertData(e)); }
}

// The EVM transaction that carried addTransaction: first log tagged with the txId.
async function submitInfo(txId, fromBlock) {
  const logs = await retry(() => pc.request({ method: 'eth_getLogs', params: [{ fromBlock: '0x' + fromBlock.toString(16), toBlock: 'latest', address: chain.consensusMainContract.address, topics: [null, txId] }] }));
  if (!logs.length) return {};
  const evmHash = logs[0].transactionHash;
  const r = await retry(() => pc.getTransactionReceipt({ hash: evmHash }));
  return { evmHash, block: Number(r.blockNumber), l2GasUsed: r.gasUsed.toString(), l2GasCost: (r.gasUsed * r.effectiveGasPrice).toString() };
}

async function buildFees(c, k, policy, contract) {
  const ar = k.preset === 'sdk-default' ? undefined : PRESETS[k.preset];
  let o = k.preset === 'sdk-default' ? {} : { leaderTimeunitsAllocation: 100n, validatorTimeunitsAllocation: 200n, appealRounds: ar, rotations: Array(Number(ar) + 1).fill(1n) };
  if (k.executionBudget === 'floor') o.executionBudgetPerRound = policy.executionBudgetFloor;
  if (k.receiptCapBelow) o.receiptFeeMaxGasPrice = policy.receiptGasPrice - 1n;
  let messageAllocations;
  if (k.messageFees === 'measured') {
    const child = await c.estimateTransactionFees({ appealRounds: 0n, rotations: [1n] });
    messageAllocations = [{ messageType: 1, onAcceptance: true, recipient: contract, callKey: deriveInternalMessageCallKey('on_ping'), budget: child.feeValue, feeParams: encodeInternalMessageFeeParams({ ...child.distribution }) }];
    o.messageAllocations = messageAllocations;
  } else if (k.messageFees === 0n) o.totalMessageFees = 0n;
  const est = await retry(() => c.estimateTransactionFees(o));
  let feeValue = est.feeValue;
  if (k.feeMultiplier) feeValue *= k.feeMultiplier;
  if (k.feeDelta) feeValue += k.feeDelta;
  return { distribution: est.distribution, feeValue, quotedFeeValue: est.feeValue, messageAllocations: est.messageAllocations ?? messageAllocations };
}

if (mode === 'redecode') {
  const st = load();
  for (const t of st.txs) if (t.evmHash && (t.error || t.id === 'C00')) { t.decoded = await replayRevert(t.evmHash); console.log(t.id, t.decoded.name, t.decoded.args); }
  save(st);
}

if (mode === 'submit') {
  const account = await loadAccount();
  const c = createClient({ chain, account });
  const st = load();
  const policy = await retry(() => c.getCurrentFeePolicy());
  st.policy = policy; st.account = account.address; st.consensus = chain.consensusMainContract.address; st.feeManager = chain.feeManagerContract.address;

  // Admission check first: on Clarke this is the wall.
  const epoch = await retry(() => c.getEpochInfo());
  st.epoch = epoch;
  if (epoch.activeValidatorsCount === 0n || epoch.activeValidatorsCount === '0') {
    console.log(`${label}: 0 active validators (epoch ${epoch.currentEpoch}); next epoch ~ ${epoch.nextEpochEstimate}. Every addTransaction reverts with TooFewValidatorsForAdmission.`);
    if (argv.includes('--evidence-tx')) {
      // one deliberately-forced submission so the revert is visible on the explorer
      const est = await c.estimateTransactionFees({ appealRounds: 0n, rotations: [1n] });
      const before = await pc.getBalance({ address: account.address });
      let err = null, txId = null;
      try { txId = await c.deployContract({ code: CODE, args: ['clarke'], fees: { distribution: est.distribution, feeValue: est.feeValue }, gas: 3_000_000n }); }
      catch (e) { err = String(e.message).slice(0, 600); }
      const after = await pc.getBalance({ address: account.address });
      const m = err && err.match(/0x[0-9a-f]{64}/i);
      const decoded = m ? await replayRevert(m[0]) : null;
      st.txs.push({ id: 'C00', case: 'Clarke admission evidence (forced gas, deploy)', network: label, txId, evmHash: m ? m[0] : null, error: err, decoded, feeValue: est.feeValue.toString(), balanceBefore: before.toString(), balanceAfter: after.toString(), l2Cost: (before - after).toString(), submittedAt: new Date().toISOString() });
      console.log('evidence tx', m ? `${EXPLORER}/tx/${m[0]}` : err);
    }
    save(st);
    process.exit(0);
  }

  let contract = opt('--contract', st.contract);
  if (!contract) {
    const est = await c.estimateTransactionFees({ appealRounds: 0n, rotations: [1n] });
    const b0 = await pc.getBlockNumber(); const before = await pc.getBalance({ address: account.address });
    const txId = await c.deployContract({ code: CODE, args: ['fee-tests'], fees: { distribution: est.distribution, feeValue: est.feeValue } });
    const after = await pc.getBalance({ address: account.address });
    let tx; for (let i = 0; i < 30; i++) { await sleep(4000); tx = await retry(() => c.getTransaction({ hash: txId })); if (tx.recipient && tx.statusName !== 'PENDING') break; }
    contract = tx.recipient;
    st.txs.push({ id: 'D01', case: 'deploy FeeProbe (low preset)', method: 'deploy', txId, feeValue: est.feeValue.toString(), quotedFeeValue: est.feeValue.toString(), distribution: est.distribution, balanceBefore: before.toString(), balanceAfterSubmit: after.toString(), ...(await submitInfo(txId, b0)), submittedAt: new Date().toISOString() });
  }
  st.contract = contract; save(st);

  const only = opt('--only', null)?.split(',');
  for (const k of cases({ contract })) {
    if (only && !only.includes(k.id)) continue;
    if (st.txs.find((t) => t.id === k.id && (t.txId || t.preflight))) { console.log(k.id, 'already done'); continue; }
    const fees = await buildFees(c, k, policy, contract);
    const validUntil = k.validUntilOffset ? BigInt(Math.floor(Date.now() / 1000) + k.validUntilOffset) : undefined;
    const b0 = await pc.getBlockNumber();
    const before = await pc.getBalance({ address: account.address });
    let txId = null, err = null;
    try { txId = await c.writeContract({ address: contract, functionName: k.method, args: k.args, validUntil, fees: { distribution: fees.distribution, feeValue: fees.feeValue, messageAllocations: fees.messageAllocations } }); }
    catch (e) { err = String(e.message).slice(0, 700); }
    const after = await pc.getBalance({ address: account.address });
    const rec = { id: k.id, group: k.group, case: k.why, method: k.method, args: k.args, preset: k.preset, expect: k.expect, txId, feeValue: fees.feeValue.toString(), quotedFeeValue: fees.quotedFeeValue.toString(), distribution: fees.distribution, messageAllocations: fees.messageAllocations ?? null, validUntil: validUntil?.toString() ?? null, balanceBefore: before.toString(), balanceAfterSubmit: after.toString(), submittedAt: new Date().toISOString() };
    if (err) {
      const m = err.match(/0x[0-9a-f]{64}/i);
      rec.error = err;
      rec.preflight = /would revert/i.test(err) ? 'refused before broadcast (eth_estimateGas revert)' : 'broadcast and reverted on-chain';
      rec.evmHash = /would revert/i.test(err) ? null : (m ? m[0] : null); rec.l2Cost = (before - after).toString();
      rec.decoded = rec.evmHash ? await replayRevert(rec.evmHash) : decodeRevert(revertData({ message: err }));
    } else Object.assign(rec, await submitInfo(txId, b0));
    st.txs.push(rec); save(st);
    console.log(k.id, k.method, txId || `ERR ${rec.decoded?.name} (${rec.preflight})`);
    await sleep(1500);
  }
}

if (mode === 'collect') {
  const st = load();
  const c = createClient({ chain });
  const account = argv.includes('--finalize') ? await loadAccount() : null;
  const cw = account ? createClient({ chain, account }) : null;
  for (const t of st.txs) {
    if (!t.txId) continue;
    const tx = await retry(() => c.getTransaction({ hash: t.txId }));
    const lc = await retry(() => c.advanced.getTransactionLifecycle({ hash: t.txId })).catch(() => null);
    t.status = tx.statusName; t.result = tx.txExecutionResultName; t.consensus = tx.resultName; t.rounds = String(tx.numOfRounds);
    t.resolutionAction = lc?.resolutionAction ?? null;
    if (['ACCEPTED', 'UNDETERMINED', 'LEADER_TIMEOUT', 'VALIDATORS_TIMEOUT'].includes(t.status)) {
      try {
        const q = await retry(() => pc.readContract({ address: chain.consensusDataContract.address, abi: APPEAL_QUOTE_ABI, functionName: 'estimateLatestAppealCharge', args: [t.txId] }));
        t.appealQuote = { decisionId: q[0].toString(), bond: q[1].toString(), funding: q[2].toString(), appealDeadline: q[3].toString(), quotedAt: Math.floor(Date.now() / 1000) };
      } catch (e) { t.appealQuoteError = String(e.shortMessage || e.message).slice(0, 160); }
    }
    if (t.status !== 'FINALIZED' && lc?.resolutionAction === 'Finalize' && cw) {
      try { await cw.finalizeTransaction({ txId: t.txId }); t.finalizedByUs = true; } catch (e) { t.finalizeError = String(e.message).slice(0, 200); }
    }
    if ((t.status === 'FINALIZED' || t.status === 'CANCELED') && t.refund === undefined && t.block) {
      // refund = positive balance moves of the sender in blocks that carry this txId's logs (after submission)
      const logs = await retry(() => pc.request({ method: 'eth_getLogs', params: [{ fromBlock: '0x' + (t.block + 1).toString(16), toBlock: 'latest', topics: [null, t.txId] }] }));
      const blocks = [...new Set(logs.map((l) => Number(l.blockNumber)))];
      let refund = 0n; const moves = [];
      for (const b of blocks) {
        const [x, y] = await Promise.all([pc.getBalance({ address: st.account, blockNumber: BigInt(b - 1) }), pc.getBalance({ address: st.account, blockNumber: BigInt(b) })]);
        const evmHash = logs.find((l) => Number(l.blockNumber) === b).transactionHash;
        const rc = await retry(() => pc.getTransactionReceipt({ hash: evmHash }));
        const ownGas = rc.from.toLowerCase() === st.account.toLowerCase() ? rc.gasUsed * rc.effectiveGasPrice : 0n; // our own finalize call
        const delta = y - x + ownGas;
        if (delta > 0n) { refund += delta; moves.push({ block: b, delta: delta.toString(), evmHash, ownFinalizeGas: ownGas.toString() }); }
        await sleep(250);
      }
      t.refund = refund.toString(); t.refundMoves = moves;
      t.consumed = (BigInt(t.feeValue) - refund).toString();
    }
    console.log(t.id, t.status, t.result, t.resolutionAction, 'refund', t.refund ?? '-');
    save(st);
    await sleep(500);
  }
  // Several of our txs can settle in the same block (E03 + E04 were cancelled together), so a block's
  // balance delta is the sum of their refunds.  Split such a delta in proportion to each tx's feeValue.
  const byBlock = {};
  for (const t of st.txs) for (const m of t.refundMoves ?? []) (byBlock[m.block] ??= []).push(t);
  for (const t of st.txs) {
    if (!t.refundMoves?.length) continue;
    let refund = 0n;
    for (const m of t.refundMoves) {
      const sharers = byBlock[m.block];
      const total = BigInt(m.blockDelta ?? m.delta);
      if (sharers.length > 1) {
        const w = sharers.reduce((a, x) => a + BigInt(x.feeValue), 0n);
        m.blockDelta = total.toString(); m.sharedWith = sharers.filter((x) => x !== t).map((x) => x.id);
        m.delta = (total * BigInt(t.feeValue) / w).toString();
      }
      refund += BigInt(m.delta);
    }
    t.refund = refund.toString(); t.consumed = (BigInt(t.feeValue) - refund).toString();
  }
  save(st);
}
