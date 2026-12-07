import json, pathlib, pytest
from fee_math import round_fees, fee_value, taxable_work

RES = pathlib.Path(__file__).resolve().parent.parent / "results" / "feemanager_parity.json"
DATA = json.loads(RES.read_text())


def _cases():
    for net in DATA:
        for r in net["results"]:
            if "roundFees" in r:
                yield pytest.param(net["network"], r, id=f'{net["network"]}:{r["tag"]}')


@pytest.mark.parametrize("network,case", list(_cases()))
def test_model_matches_live_feemanager(network, case):
    assert round_fees(case["dist"])["round_fees"] == int(case["roundFees"])


def test_overlay_is_15_percent_of_gross():
    d = {"leaderTimeunitsAllocation": 100, "validatorTimeunitsAllocation": 200, "appealRounds": 0,
         "executionBudgetPerRound": 0, "rotations": [3], "maxPriceGenPerTimeUnit": 2}
    r = round_fees(d)
    assert r["taxable"] == 8800 and r["overlay"] == 1552   # 8800 * 1500 / 8500
    assert round((r["overlay"]) / (r["taxable"] + r["overlay"]), 3) == 0.150


def test_sdk_default_deposit_clarke():
    # genlayer-js estimateTransactionFees({}) on Clarke, recorded 2026-12-07: 4000000000010352
    d = {"leaderTimeunitsAllocation": 100, "validatorTimeunitsAllocation": 200, "appealRounds": 0,
         "executionBudgetPerRound": 10**15, "rotations": [3], "maxPriceGenPerTimeUnit": 2, "totalMessageFees": 0}
    assert fee_value(d) == 4000000000010352


def test_execution_budget_dominates_deposit():
    # with GENPerTimeUnit = 1 wei, time-unit fees are ~1e4 wei; the execution budget is ~1e15 wei
    for net in DATA:
        for r in net["results"]:
            if "roundFees" in r and int(r["dist"]["executionBudgetPerRound"]) >= 10**12:
                parts = round_fees(r["dist"])
                assert parts["execution"] / parts["round_fees"] > 0.99


def test_rotations_shape_must_match_appeal_rounds():
    with pytest.raises(ValueError):
        taxable_work({"leaderTimeunitsAllocation": 1, "validatorTimeunitsAllocation": 1, "appealRounds": 1, "rotations": [1]})
