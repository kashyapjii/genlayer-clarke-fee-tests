"""The genlayer CLI's --fee-preset (low/standard/high = 0/1/2 appeal rounds) and
--appeal-rounds, applied to fee-profile.studio.json on testnet-clarke, must equal
the Phase 3 deposit model.  Values recorded live in results/cli_presets.json."""
import json, pathlib
from fee_math import fee_value, PRESET_APPEAL_ROUNDS

ROOT = pathlib.Path(__file__).resolve().parent.parent
PROFILE = json.loads((ROOT / "fee-profile.studio.json").read_text())
CLI = {r["case"]: r for r in json.loads((ROOT / "results" / "cli_presets.json").read_text())["rows"]}


def model(entry, appeal_rounds, cap=2):
    rot = int(entry["rotationsPerRound"])
    return fee_value({"leaderTimeunitsAllocation": int(entry["leaderTimeunitsAllocation"]),
                      "validatorTimeunitsAllocation": int(entry["validatorTimeunitsAllocation"]),
                      "appealRounds": appeal_rounds, "rotations": [rot] * (appeal_rounds + 1),
                      "executionBudgetPerRound": int(entry["executionBudgetPerRound"]),
                      "maxPriceGenPerTimeUnit": cap, "totalMessageFees": int(entry["totalMessageFees"])})


def test_presets_match_model():
    for name, ar in PRESET_APPEAL_ROUNDS.items():
        row = CLI[f"deploy profile, {name}"]
        assert row["ok"] and int(row["appealRounds"]) == ar
        assert int(row["feeValue"]) == model(PROFILE["deploy"], ar)


def test_explicit_appeal_rounds_override():
    row = CLI["deploy profile, --appeal-rounds 5"]
    assert int(row["appealRounds"]) == 5 and int(row["feeValue"]) == model(PROFILE["deploy"], 5)


def test_preset_without_profile_is_ignored():
    # finding: without --fee-profile the preset flag changes nothing (rotations fall back to maxRotations=3)
    lo, hi = CLI["no profile, --fee-preset low"], CLI["no profile, --fee-preset high"]
    assert lo["feeValue"] == hi["feeValue"] and lo["rotations"] == ["3"]


def test_targeted_estimate_needs_gen_call_on_clarke():
    # finding: method-targeted estimate-fees simulates via gen_call even with a profile; Clarke has no public GenLayer RPC yet
    row = CLI["method profile (set_small), standard"]
    assert not row["ok"] and "gen_call" in row["error"]


def test_deposit_growth_per_appeal_round_is_execution_dominated():
    # each extra funded appeal round adds 2 more leader rounds of execution budget (appeal round + re-execution)
    lo, st, hi = (int(CLI[f"deploy profile, {p}"]["feeValue"]) for p in ("low", "standard", "high"))
    exec_ = int(PROFILE["deploy"]["executionBudgetPerRound"])
    assert (st - lo) // exec_ == 3 and (hi - st) // exec_ == 3
