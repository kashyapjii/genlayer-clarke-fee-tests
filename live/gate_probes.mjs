// Submission-gate probes: what does ConsensusMain.addTransaction do with each
// malformed / underfunded fee input?  Pure eth_call + eth_estimateGas, so it
// costs nothing and needs no key (any funded "from" works for value checks).
//
//   node live/gate_probes.mjs [clarke|bradbury|both] [--from 0x...]
//
// Writes results/gate_probes.json
import fs from 'fs';
import { createClient, abi } from 'genlayer-js';
import { testnetClarke, testnetBradbury } from 'genlayer-js/chains';
import { createPublicClient, http, encodeFunctionData, zeroAddress } from 'viem';
import { ADD_TRANSACTION_ABI, FEE_MANAGER_ABI } from './abi.mjs';
import { revertData, decodeRevert } from './decode.mjs';
import { J, RPC } from './lib.mjs';

const args = process.argv.slice(2);
const which = args.find((a) => !a.startsWith('--') && !a.startsWith('0x')) || 'both';
const FROM = args.includes('--from') ? args[args.indexOf('--from') + 1] : '0x48f97cbe0BB2b4Fb1709792127EDc9038ED583F2';
const pc = createPublicClient({ transport: http(RPC) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROBE_CODE = '# v0.4.0\n# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }\nimport genlayer as gl\nclass P(gl.contract.Contract):\n    def __init__(self):\n        pass\n';
const { calldata, transactions } = abi;
const deployData = transactions.serialize([PROBE_CODE, calldata.encode(calldata.makeCalldataObject(undefined, [], undefined)), false]);

async function roundFees(chain, dist) {
  return pc.readContract({ address: chain.feeManagerContract.address, abi: FEE_MANAGER_ABI, functionName: 'calculateRoundFees', args: [dist, 5n, 0n] });
}

async function probe(chain, label) {
  const client = createClient({ chain });
  const base = await client.estimateTransactionFees({ appealRounds: 0n, rotations: [1n] });
  const policy = base.policy;
  const now = BigInt(Math.floor(Date.now() / 1000));
  const d0 = base.distribution;
  const mk = (over = {}) => ({ ...d0, ...over });
  const cases = [
    { id: 'G00', name: 'baseline: SDK estimate, exact feeValue', dist: mk(), feeValue: base.feeValue },
    { id: 'G01', name: 'underfunded: feeValue = required - 1 wei', dist: mk(), feeValue: base.feeValue - 1n },
    { id: 'G02', name: 'feeValue = 0 with a fee distribution', dist: mk(), feeValue: 0n },
    { id: 'G03', name: 'overfunded: feeValue = 10x required', dist: mk(), feeValue: base.feeValue * 10n },
    { id: 'G04', name: 'storage price ceiling below live price', dist: mk({ storageFeeMaxGasPrice: policy.storageUnitPrice - 1n }), recompute: true },
    { id: 'G05', name: 'receipt price ceiling below live price', dist: mk({ receiptFeeMaxGasPrice: policy.receiptGasPrice - 1n }), recompute: true },
    { id: 'G05b', name: 'receipt price ceiling = 1 wei', dist: mk({ receiptFeeMaxGasPrice: 1n }), recompute: true },
    { id: 'G06', name: 'GEN-per-time-unit ceiling = 0 (below live price of 1 wei)', dist: mk({ maxPriceGenPerTimeUnit: 0n }), recompute: true },
    { id: 'G07', name: 'validUntil already expired (now - 1h)', dist: mk(), feeValue: base.feeValue, validUntil: now - 3600n },
    { id: 'G08', name: 'validUntil = now + 5s (near expiry)', dist: mk(), feeValue: base.feeValue, validUntil: now + 5n },
    { id: 'G09', name: 'executionBudgetPerRound = 0', dist: mk({ executionBudgetPerRound: 0n }), recompute: true },
    { id: 'G10', name: 'executionBudgetPerRound = policy floor - 1', dist: mk({ executionBudgetPerRound: policy.executionBudgetFloor - 1n }), recompute: true },
    { id: 'G11', name: 'executionBudgetPerRound = policy floor', dist: mk({ executionBudgetPerRound: policy.executionBudgetFloor }), recompute: true },
    { id: 'G12', name: 'appealRounds=1 but rotations has 1 entry (shape mismatch)', dist: mk({ appealRounds: 1n }), feeValue: base.feeValue * 3n },
    { id: 'G13', name: 'leaderTimeunitsAllocation = 0', dist: mk({ leaderTimeunitsAllocation: 0n }), recompute: true },
    { id: 'G14', name: 'validatorTimeunitsAllocation = 0', dist: mk({ validatorTimeunitsAllocation: 0n }), recompute: true },
    { id: 'G15', name: 'totalMessageFees=1e15 but feeValue covers round fees only', dist: mk({ totalMessageFees: 10n ** 15n }), feeValue: base.feeValue },
    { id: 'G16', name: 'numOfInitialValidators = 4 (not a protocol size)', dist: mk(), feeValue: base.feeValue, nInit: 4n },
    { id: 'G17', name: 'maxRotations = 0 with rotations [1]', dist: mk(), feeValue: base.feeValue, maxRotations: 0n },
    { id: 'G18', name: 'no fees at all (legacy, pre-Phase-3 style)', dist: mk({ leaderTimeunitsAllocation: 0n, validatorTimeunitsAllocation: 0n, executionBudgetPerRound: 0n, rotations: [0n], maxPriceGenPerTimeUnit: 0n, storageFeeMaxGasPrice: 0n, receiptFeeMaxGasPrice: 0n }), feeValue: 0n },
  ];
  const GAS_PRICE = await pc.getGasPrice(); // simulate with the real L2 gas price: the receipt-price check reads tx.gasprice
  const out = [];
  for (const c of cases) {
    let feeValue = c.feeValue;
    let quoteError = null;
    if (c.recompute) {
      try { feeValue = (await roundFees(chain, c.dist)) + c.dist.totalMessageFees; }
      catch (e) { quoteError = decodeRevert(revertData(e)); feeValue = base.feeValue; }
    }
    const params = {
      sender: FROM, recipient: zeroAddress, numOfInitialValidators: c.nInit ?? 5n,
      maxRotations: c.maxRotations ?? BigInt(chain.defaultConsensusMaxRotations), validUntil: c.validUntil ?? now + 3600n,
      saltNonce: 0n, userValue: 0n, feesDistribution: c.dist, txCalldata: deployData, messageAllocations: [],
    };
    const data = encodeFunctionData({ abi: ADD_TRANSACTION_ABI, functionName: 'addTransaction', args: [params] });
    let result;
    try {
      const gas = await pc.estimateGas({ account: FROM, to: chain.consensusMainContract.address, data, value: feeValue, gasPrice: GAS_PRICE });
      result = { outcome: 'would-submit', gas: gas.toString() };
    } catch (e) {
      const dec = decodeRevert(revertData(e));
      result = { outcome: 'reverts', ...dec };
    }
    out.push({ network: label, id: c.id, case: c.name, feeValue: feeValue.toString(), quoteRevert: quoteError, ...result });
    console.log(label, c.id, c.name.padEnd(58), '->', result.outcome, result.name || '', (result.args || []).join(','), quoteError ? `[quote: ${quoteError.name}]` : '');
    await sleep(350);
  }
  return { network: label, consensus: chain.consensusMainContract.address, feeManager: chain.feeManagerContract.address, policy, baselineFeeValue: base.feeValue, probedAt: new Date().toISOString(), from: FROM, cases: out };
}

const results = [];
if (which === 'clarke' || which === 'both') results.push(await probe(testnetClarke, 'clarke'));
if (which === 'bradbury' || which === 'both') results.push(await probe(testnetBradbury, 'bradbury-phase3'));
const dir = new URL('../results/', import.meta.url).pathname;
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(dir + 'gate_probes.json', J(results, 1));
