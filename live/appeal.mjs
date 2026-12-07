// Validator appeals against our own accepted transactions (appeal posture test).
//   node live/appeal.mjs --network bradbury W01 P01
import fs from 'fs';
import { createClient } from 'genlayer-js';
import { testnetClarke, testnetBradbury } from 'genlayer-js/chains';
import { loadAccount, pc, sleep } from './lib.mjs';
const argv = process.argv.slice(2);
const net = argv.includes('--network') ? argv[argv.indexOf('--network') + 1] : 'clarke';
const chain = net === 'bradbury' ? testnetBradbury : testnetClarke;
const label = net === 'bradbury' ? 'bradbury-phase3' : 'clarke';
const STATE = new URL(`../results/live_state.${label}.json`, import.meta.url).pathname;
const st = JSON.parse(fs.readFileSync(STATE, 'utf8'));
const account = await loadAccount();
const c = createClient({ chain, account });
for (const id of argv.filter((a) => /^[A-Z]\d\d$/.test(a))) {
  const t = st.txs.find((x) => x.id === id);
  if (t.appeal) { console.log(id, 'already appealed'); continue; }
  const charge = await c.getAppealCharge({ txId: t.txId });
  const before = await pc.getBalance({ address: account.address });
  const b0 = await pc.getBlockNumber();
  let res = null, err = null;
  try { res = await c.appealTransaction({ txId: t.txId, value: charge }); } catch (e) { err = String(e.message).slice(0, 500); }
  const after = await pc.getBalance({ address: account.address });
  const logs = await pc.request({ method: 'eth_getLogs', params: [{ fromBlock: '0x' + (b0 + 1n).toString(16), toBlock: 'latest', topics: [null, t.txId] }] });
  const evm = logs.length ? logs[0].transactionHash : null;
  let gas = null; if (evm) { const r = await pc.getTransactionReceipt({ hash: evm }); if (r.from.toLowerCase() === account.address.toLowerCase()) gas = (r.gasUsed * r.effectiveGasPrice).toString(); }
  t.appeal = { charge: charge.toString(), appealPrefundedRounds: String(t.distribution.appealRounds), evmHash: evm, l2Gas: gas, balanceDelta: (after - before).toString(), result: res ? String(res) : null, error: err, at: new Date().toISOString() };
  console.log(id, 'charge', charge.toString(), 'evm', evm, err || 'ok');
  fs.writeFileSync(STATE, JSON.stringify(st, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 1));
  await sleep(2000);
}
