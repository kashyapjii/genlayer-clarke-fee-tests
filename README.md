# GenLayer Clarke fee tests

[![CI](https://github.com/kashyapjii/genlayer-clarke-fee-tests/actions/workflows/ci.yml/badge.svg)](https://github.com/kashyapjii/genlayer-clarke-fee-tests/actions/workflows/ci.yml)
· Results page: https://kashyapjii.github.io/genlayer-clarke-fee-tests/ · Full results: [`results/RESULTS.md`](results/RESULTS.md)

Tests for GenLayer's Phase 3 fee system (the FeeManager that Testnet Clarke runs), done three ways:

1. **Live matrix on chain 4221**: 18 transactions covering each fee category (receipt, storage, LLM, web, contract error, internal messages), appeal postures, and budget edges. Each one records the deposit, the outcome, the refund and the appeal quote, with explorer links.
2. **Submission gates**: 20 `eth_call` probes of `addTransaction` with malformed or underfunded fee inputs, decoded to the contract's custom errors.
3. **Model and simulator audit**: an independent Python model of the deposit math, checked against live `FeeManager.calculateRoundFees` on 98 cases, and a sweep of all 484 paths of the official [genlayer-fee-distribution-simulator](https://github.com/genlayerlabs/genlayer-fee-distribution-simulator) (commit `101c31e`).

## Why the live matrix ran on Bradbury Phase 3, not Clarke

Clarke is in **epoch 0 with 0 active validators**. Every `addTransaction` on Clarke's ConsensusMain (`0xa44222E0beDaB12329557499ae6E555b1c9D02ee`) reverts with `TooFewValidatorsForAdmission(0, 5)` before any fee check runs. Evidence: [0xd0b46f88…168c](https://scan.testnet-chain.genlayer.com/tx/0xd0b46f88fdece04e5d7c18725a0c0e4867ea14ebc7759af389000a123827168c).

So the transactions ran on the **Bradbury Phase 3 deployment** (ConsensusMain `0x0f4F0e05475723790E4a2ed0598370783C300926`, FeeManager `0x8E8B6194020dB1CbEf9C6c9dcFeE8FfF1e5E33c3`). It is on the same chain 4221, uses the same GEN, has the same live fee policy, and its FeeManager returns exactly the same `calculateRoundFees` as Clarke's (`0xd072dce2439d46C1F972810C6593D744c919b48a`) on all 25 shared cases ([`results/feemanager_parity.json`](results/feemanager_parity.json)). Read-only checks (parity, CLI presets) ran against Clarke itself.

The runner takes `--network clarke` (the default). Once Clarke admits transactions (next epoch estimated around Thu 10 Dec 2026, 18:35 IST), the same matrix can be rerun there unchanged.

## Results

Live matrix. Tx links go to the EVM transaction that carried `addTransaction` on [scan.testnet-chain.genlayer.com](https://scan.testnet-chain.genlayer.com). "Refund" is the GEN that came back to the sender after the transaction settled.

<!-- live-table:start -->
Network: Bradbury Phase 3 consensus `0x0f4F0e05475723790E4a2ed0598370783C300926` / FeeManager `0x8E8B6194020dB1CbEf9C6c9dcFeE8FfF1e5E33c3` on chain 4221. Test contract `0x3686d82081a0398196822CA2149D0569110001ad`, sender `0x48f97cbe0BB2b4Fb1709792127EDc9038ED583F2`. Live policy: genPerTimeUnit 1 wei, storageUnitPrice 250000000, receiptGasPrice 10000000, executionBudgetFloor 2484080000000. 0/18 finalized at last collect.

| ID | Case | Preset | feeValue | Outcome | Refund | Appeal quote | Explorer |
|---|---|---|---|---|---|---|---|
| D01 | deploy FeeProbe (low preset) | low | 0.002000 GEN | ACCEPTED / FINISHED_WITH_RETURN | window open | bond 1400 + funding 0.002000 GEN | [0x1d7a0572…](https://scan.testnet-chain.genlayer.com/tx/0x1d7a05720504be3a082be891084069a239d8b7c9a388f71b490635decb7e3092) |
| W01 | cheapest write: receipt + one small storage slot | low | 0.002000 GEN | ACCEPTED / FINISHED_WITH_RETURN | window open | bond 2200 + funding 0.002000 GEN | [0x05855470…](https://scan.testnet-chain.genlayer.com/tx/0x0585547098a68d4aefd0952525ea669bcd6f329211781de60e6cbd1a96bbd6c1) |
| W02 | 1 KB storage write | low | 0.002000 GEN | ACCEPTED / FINISHED_WITH_RETURN | window open | bond 1400 + funding 0.002000 GEN | [0x63844e5d…](https://scan.testnet-chain.genlayer.com/tx/0x63844e5df64fde7cc40e2b9a92600af85f4f14e602962acab970ce3cbab2d2dd) |
| W03 | 15 KB storage write: storage should scale with bytes | low | 0.002000 GEN | ACCEPTED / FINISHED_WITH_RETURN | window open | bond 1400 + funding 0.002000 GEN | [0x3f8e6ecd…](https://scan.testnet-chain.genlayer.com/tx/0x3f8e6ecd07c282d1843326dd3c48f5314a50e7dc19d162dac6c60e748cfd319f) |
| W04 | one LLM call under strict_eq (nondeterministic work) | low | 0.002000 GEN | ACCEPTED / FINISHED_WITH_RETURN | window open | bond 1400 + funding 0.002000 GEN | [0x1084618b…](https://scan.testnet-chain.genlayer.com/tx/0x1084618b54ac3f296728310d836270c046e3fd73d4fd4cc816df5a4320365bbe) |
| W05 | one web render under strict_eq (nondeterministic work) | low | 0.002000 GEN | ACCEPTED / FINISHED_WITH_RETURN | window open | bond 1400 + funding 0.002000 GEN | [0x66e7d1af…](https://scan.testnet-chain.genlayer.com/tx/0x66e7d1afcd5e4722f7c0f4061cdf70d012845ba5ed49113d16c644f6064583d3) |
| W06 | contract UserError: consensus fees still consumed | low | 0.002000 GEN | ACCEPTED / FINISHED_WITH_ERROR | window open | bond 1400 + funding 0.002000 GEN | [0x241027c7…](https://scan.testnet-chain.genlayer.com/tx/0x241027c752f1ce4d0d10ca21502df5962938a427659240b8f1a81abcee27c91f) |
| W07 | emits one internal on-acceptance message, message budget funded | low | 0.004000 GEN | ACCEPTED / FINISHED_WITH_ERROR | window open | bond 1400 + funding 0.002000 GEN | [0x1215b5ee…](https://scan.testnet-chain.genlayer.com/tx/0x1215b5eea9310058d70f62d18d36719643fdd176820a9b4cfa3d197480284f47) |
| W08 | emits a message with totalMessageFees = 0 (unfunded child) | low | 0.002000 GEN | ACCEPTED / FINISHED_WITH_ERROR | window open | bond 1400 + funding 0.002000 GEN | [0x52a9f39b…](https://scan.testnet-chain.genlayer.com/tx/0x52a9f39b887f0bbbb1c26896e3fa61f71814aba56edc57b4e321a537644c337a) |
| P01 | CLI standard preset = 1 funded appeal round | standard | 0.005000 GEN | ACCEPTED / FINISHED_WITH_RETURN | window open | bond 2200 + funding 0.002000 GEN | [0x15a7e7ba…](https://scan.testnet-chain.genlayer.com/tx/0x15a7e7bab4802b26ba9fdcfd0cc3f3ea09062724478dafca267e6851f76e99a9) |
| P02 | CLI high preset = 2 funded appeal rounds | high | 0.008000 GEN | ACCEPTED / FINISHED_WITH_RETURN | window open | bond 1400 + funding 8470 wei | [0x943c5f2c…](https://scan.testnet-chain.genlayer.com/tx/0x943c5f2cced8076e73d7167d4f56a59e0f2f9af74dcdb502f39e887377992b6e) |
| P03 | estimateTransactionFees({}) with omitted rotations funds maxRotations (3) per round | sdk-default | 0.004000 GEN | ACCEPTED / FINISHED_WITH_RETURN | window open | bond 1400 + funding 0.002000 GEN | [0xa3242aa4…](https://scan.testnet-chain.genlayer.com/tx/0xa3242aa42f400f631c478f11c5039b25ea44cafd566625f69566f1588c06936c) |
| E01 | execution budget at the policy floor for a 15 KB write | low | 0.000005 GEN | ACCEPTED / FINISHED_WITH_ERROR | window open | bond 1400 + funding 0.000005 GEN | [0xd0da9128…](https://scan.testnet-chain.genlayer.com/tx/0xd0da91283b98aac72783379dfbd07f5c212240dfcaefcd5387e32d51b9a1a4bd) |
| E02 | feeValue 10x the quote: is the surplus refunded? | low | 0.020000 GEN | ACCEPTED / FINISHED_WITH_RETURN | window open | bond 1400 + funding 0.002000 GEN | [0xac7061e6…](https://scan.testnet-chain.genlayer.com/tx/0xac7061e67e490f10315952643cfbc014219b4d1b6177561b1ea5ffbc6f040eef) |
| E03 | validUntil one hour in the past (docs: latest activation time) | low | 0.002000 GEN | CANCELED / NOT_VOTED | 0.004000 GEN | - | [0xe262e8bd…](https://scan.testnet-chain.genlayer.com/tx/0xe262e8bd89be880882a07f60d06d666eec24974d2d8835a330463862b056a4a6) |
| E04 | validUntil 20 s ahead: races activation | low | 0.002000 GEN | CANCELED / NOT_VOTED | 0.004000 GEN | - | [0xe22aaf0d…](https://scan.testnet-chain.genlayer.com/tx/0xe22aaf0d503cfd60db84ef17886066517e7a5b33f4a53619bf5b310c791ea38f) |
| E05 | receipt price ceiling 1 wei below live price, sent through the SDK | low | 0.002000 GEN | MaxPriceExceeded(10000000, 9999999) — broadcast and reverted on-chain | window open | - | [0x8ac65aaa…](https://scan.testnet-chain.genlayer.com/tx/0x8ac65aaa3327eee85943f6573bdd47e4b3c05fc48da0c78fe86a5431c943fecb) |
| E06 | feeValue = quote - 1 wei, sent through the SDK | low | 0.002000 GEN | InsufficientFees() — refused before broadcast (eth_estimateGas revert) | window open | - | - |
<!-- live-table:end -->

Gate probes, FeeManager parity and the simulator sweep are in [`results/RESULTS.md`](results/RESULTS.md).

## Findings

**F1. The deposit model matches the live FeeManager.** `offline/fee_math.py` is written from the genlayer-js mirror and the docs, not copied from the contract. It equals live `calculateRoundFees` on **98/98 cases** (73 on Clarke, 25 on Bradbury Phase 3). With `genPerTimeUnit` at 1 wei, the execution budget is more than 99% of every realistic deposit; time-unit fees are around 10⁴ wei. The SDK default (`estimateTransactionFees({})`) funds `maxRotations` = 3 rotations, so it deposits 4.0e15 wei instead of 2.0e15 wei for `rotations: [1]` (P03 vs W01). Unused budget comes back on settlement.

**F2. The submission gates behave as documented.** `InsufficientFees` (1 wei short, zero fee, message fees not covered), `MaxPriceExceeded` (storage and receipt price ceilings below the live price), `FeeValueMustBeNonZero` (zero allocations, zero execution budget, a zero GEN-per-time-unit ceiling, legacy no-fee calls), `BudgetTooLow` (execution budget one wei under the floor; the floor itself passes), `InvalidAppealRounds` (rotations length ≠ appealRounds + 1) and `InvalidNumOfValidators` (4 validators) all fire as expected (G01–G18).

**F3. An expired `validUntil` is admitted, then cancelled with a full refund.** A `validUntil` one hour in the past (E03) and one 20 s ahead (E04) both pass `addTransaction`. Both are CANCELED at activation, with result NOT_VOTED and no execution. The fee deposit came back in full: both refunds landed in the same block, together 4,000,000,000,010,352 wei = exactly 2 × 2,000,000,000,005,176 wei ([0xe1abde2b…](https://scan.testnet-chain.genlayer.com/tx/0xe1abde2b2247543076ea9fd2d6f4b24743e71d9dc8b902e696689e2bc7f0e18f)). The sender loses only the L2 gas of the submission. The gate itself does not check expiry (G07, G08).

**F4. The SDK's preflight misses a too-low receipt price ceiling.** genlayer-js `estimateTransactionGas` leaves `gasPrice` out of its `eth_estimateGas`, so the receipt-price check (which compares against the chain gas price) passes preflight. The tx is broadcast and reverts on-chain with `MaxPriceExceeded(10000000, 9999999)`, which costs L2 gas (E05, [0x8ac65aaa…](https://scan.testnet-chain.genlayer.com/tx/0x8ac65aaa3327eee85943f6573bdd47e4b3c05fc48da0c78fe86a5431c943fecb)). An `eth_call` with the gas price set catches it (G05). A storage-ceiling or 1-wei-short fee is refused before broadcast as it should be (E06, G04).

**F5. In genlayer CLI 0.40.3, `--fee-preset` does nothing without `--fee-profile`.** `estimate-fees --fee-preset low` and `--fee-preset high` both return 4,000,000,000,010,352 wei with `appealRounds 0` and `rotations [3]`. With a profile, low/standard/high give 0/1/2 funded appeal rounds and match the model exactly; `--appeal-rounds 5` works too. A method-targeted estimate needs `gen_call`, which Clarke's public RPC does not offer yet ([`results/cli_presets.json`](results/cli_presets.json)).

**F6. The contract header decides whether anything runs.** Deploying with the `py-genlayer:1jb45…` header that older examples use ends `FINISHED_WITH_ERROR` on the Phase 3 deployment (txId `0x2a4a179e…6dfd`, EVM [0xf332d972…](https://scan.testnet-chain.genlayer.com/tx/0xf332d972244e828f2c4d036741dc3268e99312dda8592820d7aebc6965ce5af7)). The fee is still consumed. `# v0.4.0` with `py-genlayer:kzybg95x…` works (D01 onward).

**F7. The appeal cost depends on how much appeal funding was prepaid.** The live `estimateLatestAppealCharge` quote: with no prefunded appeal round (low preset, SDK default) an appellant pays the bond of **1400 wei plus about 2.0e15 wei** of funding, since it has to fund a fresh execution budget for the re-run. With appeal rounds prefunded (P02, high preset) it is **9870 wei in total** (bond 1400 + 8470). P01 (standard preset) had already used a rotation (round 1, decision 2) by the time it was quoted, and its quote was back to bond 2200 + ~2.0e15 wei. So the funding is consumed by rotations as well as by appeals.

**F8. The official simulator's invariant checker fails on every path, and nobody sees it.** On commit `101c31e`, `check_all_invariants` returns `False` on **484/484** paths of length 3–7. The violations come from `conservation_of_value` (484, a stale refund term: the checker expects a zero sender refund while the sender earned one), `appeal_bond_consistency` / `appellant_consistency` (474, it expects a validator-appeal bond of 1500 with a leader component while the live contract quotes **1400**), `leader_timeout_earning` (10) and `no_profit_from_griefing` (3). It returns `(ok, violations)` and does not raise, and the simulator's tests only catch `AssertionError`, so a False verdict never fails a test. My own pool-conservation check holds on 484/484, and the simulator's sender cost equals the Phase 3 escrow on 484/484. **334 paths** use a rotations shape that Phase 3 rejects with `InvalidAppealRounds`. Per-path data: [`results/simulator_sweep.csv`](results/simulator_sweep.csv).

**F9. Messages and failure cases.** W07 (an on-acceptance internal message with the budget measured and funded), W08 (`totalMessageFees = 0`) and E01 (a 15 KB write at the execution-budget floor) all end `FINISHED_WITH_ERROR`. Their deposits are still consumed. On Studionet, genlayer-js `estimateTransactionFeesForWrite` fails ("execution failed") for methods that revert (`fail`) or emit a message (`ping`), so you cannot get a measured fee profile for exactly the methods that most need one ([`results/studio_matrix.json`](results/studio_matrix.json)).

## Layout

```
contracts/fee_probe.py     test contract: one method per fee category
live/run_matrix.mjs        live matrix: submit, collect, --finalize, --network clarke|bradbury
live/cases.mjs             the 18 cases and what the docs say should happen
live/gate_probes.mjs       addTransaction gate probes (eth_call only)
live/parity.mjs            calculateRoundFees grid on Clarke and Bradbury Phase 3 (read-only)
live/studio_matrix.mjs     Studionet reference run with full per-category accounting
live/cli_presets.mjs       genlayer CLI preset behaviour on testnet-clarke (read-only)
offline/fee_math.py        independent deposit model
offline/test_*.py          offline suite (runs in CI)
offline/sim_sweep.py       official simulator sweep
tools/report.py            renders results/RESULTS.md, this table and docs/index.html
results/                   raw results (JSON / CSV)
```

## Reproduce

Offline (no network, no keys):

```bash
pip install -r requirements-dev.txt
make test            # clones the simulator at 101c31e into vendor/, runs pytest, checks the report is current
make sweep           # regenerate results/simulator_sweep.*
```

Read-only live checks:

```bash
npm ci
node live/parity.mjs
node live/gate_probes.mjs --network bradbury
```

Live matrix (spends testnet GEN: about 2e15 wei of deposit per case, mostly refunded, plus L2 gas):

```bash
export GL_KEYSTORE=/path/to/keystore.json GL_KEYSTORE_PW_FILE=/path/to/password   # or GL_PRIVATE_KEY
node live/run_matrix.mjs submit  --network clarke     # Clarke: records TooFewValidatorsForAdmission and stops while it has 0 validators
node live/run_matrix.mjs submit  --network bradbury
node live/run_matrix.mjs collect --network bradbury --finalize   # after the appeal window: finalize, record refunds
python3 tools/report.py
```

Keys are never printed or written to `results/`.

## License

MIT
