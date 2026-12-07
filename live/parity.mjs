// Estimator parity: query the live FeeManager.calculateRoundFees on Clarke (and the
// Bradbury Phase 3 deployment for comparison) over a deterministic grid of fee
// distributions.  Read-only, costs nothing.  The offline suite
// (offline/test_fee_math.py) then proves an independent Python model of the
// fee formula reproduces every recorded on-chain number exactly.
//
//   node live/parity.mjs            -> results/feemanager_parity.json
import fs from 'fs';
import { testnetClarke, testnetBradbury } from 'genlayer-js/chains';
import { createPublicClient, http } from 'viem';
import { FEE_MANAGER_ABI } from './abi.mjs';
import { revertData, decodeRevert } from './decode.mjs';
import { J, RPC } from './lib.mjs';

const pc = createPublicClient({ transport: http(RPC) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// deterministic PRNG so the grid is reproducible
let seed = 4221;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];

async function policyOf(chain) {
  const r = (fn, args = []) => pc.readContract({ address: chain.feeManagerContract.address, abi: FEE_MANAGER_ABI, functionName: fn, args });
  const [g, s, q, w, u] = await Promise.all([r('GENPerTimeUnit'), r('storageUnitPrice'), r('quoteGasPrice'), r('receiptWrapperBytes'), r('useChainDerivedReceiptPrice')]);
  return { GENPerTimeUnit: g, storageUnitPrice: s, quoteGasPrice: q, receiptWrapperBytes: w, useChainDerivedReceiptPrice: u, l2GasPrice: await pc.getGasPrice() };
}

function grid() {
  const cases = [];
  const base = { executionConsumed: 0n, storageFeeMaxGasPrice: 300000000n, receiptFeeMaxGasPrice: 12000000n };
  // hand-picked anchors: SDK defaults and the CLI presets low/standard/high (0/1/2 appeal rounds)
  for (const ar of [0n, 1n, 2n, 3n]) for (const rot of [0n, 1n, 3n]) {
    cases.push({ tag: `defaults ar=${ar} rot=${rot}`, leaderTimeunitsAllocation: 100n, validatorTimeunitsAllocation: 200n, appealRounds: ar, executionBudgetPerRound: 10n ** 15n, totalMessageFees: 0n, rotations: Array(Number(ar) + 1).fill(rot), maxPriceGenPerTimeUnit: 2n, ...base });
  }
  // docs' profile example (125/250/786500, 1 appeal round, rotations [1,1])
  cases.push({ tag: 'docs profile example', leaderTimeunitsAllocation: 125n, validatorTimeunitsAllocation: 250n, appealRounds: 1n, executionBudgetPerRound: 786500n, totalMessageFees: 0n, rotations: [1n, 1n], maxPriceGenPerTimeUnit: 2n, ...base });
  // random sweep
  for (let i = 0; i < 60; i++) {
    const ar = BigInt(pick([0, 0, 1, 1, 2, 3, 4]));
    cases.push({
      tag: `random #${i}`,
      leaderTimeunitsAllocation: BigInt(pick([1, 30, 100, 125, 600, 1000])),
      validatorTimeunitsAllocation: BigInt(pick([1, 30, 200, 250, 600])),
      appealRounds: ar,
      executionBudgetPerRound: BigInt(pick(['2484080000000', '1000000000000000', '786500', '5000000000000000'])),
      totalMessageFees: BigInt(pick(['0', '0', '1000000000000000'])),
      rotations: Array.from({ length: Number(ar) + 1 }, () => BigInt(pick([0, 1, 2, 3]))),
      maxPriceGenPerTimeUnit: BigInt(pick([1, 2, 5, 1000])),
      ...base,
    });
  }
  return cases;
}

async function run(chain, label, cases) {
  const out = [];
  for (let i = 0; i < cases.length; i += 4) {
    const batch = cases.slice(i, i + 4);
    const res = await Promise.all(batch.map(async (c) => {
      const { tag, ...dist } = c;
      try {
        const v = await pc.readContract({ address: chain.feeManagerContract.address, abi: FEE_MANAGER_ABI, functionName: 'calculateRoundFees', args: [dist, 5n, 0n] });
        return { tag, dist, roundFees: v };
      } catch (e) { return { tag, dist, revert: decodeRevert(revertData(e)) }; }
    }));
    out.push(...res);
    await sleep(400);
  }
  return { network: label, feeManager: chain.feeManagerContract.address, policy: await policyOf(chain), queriedAt: new Date().toISOString(), numOfValidators: 5, results: out };
}

const cases = grid();
const clarke = await run(testnetClarke, 'clarke', cases);
const bradbury = await run(testnetBradbury, 'bradbury-phase3', cases.slice(0, 25));
const dir = new URL('../results/', import.meta.url).pathname;
fs.writeFileSync(dir + 'feemanager_parity.json', J([clarke, bradbury], 1));
const same = bradbury.results.every((r, i) => J(r.roundFees ?? r.revert) === J(clarke.results[i].roundFees ?? clarke.results[i].revert));
console.log('clarke cases', clarke.results.length, 'reverts', clarke.results.filter((r) => r.revert).length, '| bradbury subset identical to clarke:', same);
