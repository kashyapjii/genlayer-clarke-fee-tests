"""Independent Python model of GenLayer Phase 3 (Clarke) deposit math.

Written from the genlayer-js 2.2.0 local mirror (calculateLocalRoundFees) and
the docs, *not* copied from the contract.  test_fee_math.py proves it equals
the live FeeManager.calculateRoundFees on every recorded case.

feeValue = roundFees + totalMessageFees, where roundFees is

  taxable  = sum over scheduled rounds of (rotations+1) * (L + N_round * V)
             (normal round 0 uses rotations[0]; appeal rounds use 1 rotation;
              re-execution rounds after an appeal use rotations[k])
  taxable *= maxPriceGenPerTimeUnit          (escrow at the user's ceiling)
  reserve  = sum over appeals k of 1.5 * bond_k,  bond_k = cost of the next
             normal round at the ceiling  (successful-appeal profit reserve)
  overlay  = taxable * bps / (10000 - bps)   (time-unit overlay, 1500 bps live)
  exec     = executionBudgetPerRound * (#leader rounds)
             #leader rounds = sum(rotations[k] + 1) + appealRounds
"""
from __future__ import annotations

VALIDATORS_PER_ROUND = [5, 7, 11, 13, 23, 25, 47, 49, 95, 97, 191, 193, 383, 385, 767, 769, 1535, 1537]


def _vpr(i: int) -> int:
    return VALIDATORS_PER_ROUND[min(max(i, 0), len(VALIDATORS_PER_ROUND) - 1)]


def round_fee(n: int, rotations: int, leader: int, validator: int) -> int:
    return rotations * (leader + n * validator)


def taxable_work(d: dict, n_initial: int = 5) -> int:
    ar = int(d["appealRounds"]); rot = [int(r) for r in d["rotations"]]
    if ar != len(rot) - 1:
        raise ValueError("InvalidAppealRounds")
    L, V = int(d["leaderTimeunitsAllocation"]), int(d["validatorTimeunitsAllocation"])
    start = VALIDATORS_PER_ROUND.index(n_initial)
    work = round_fee(VALIDATORS_PER_ROUND[start], rot[0] + 1, L, V)
    idx, this_round = 1, 1
    for off in range(1, ar * 2 + 1):
        if off % 2 == 0 and idx < len(rot):
            this_round = rot[idx] + 1; idx += 1
        elif off % 2 == 1:
            this_round = 1  # validator-appeal committee: no leader rotations
        work += round_fee(_vpr(off), this_round, L, V)
    return work


def round_fees(d: dict, overlay_bps: int = 1500, n_initial: int = 5) -> dict:
    cap = int(d["maxPriceGenPerTimeUnit"])
    tw = taxable_work(d, n_initial)
    taxable = tw * cap if cap > 0 else tw
    L, V = int(d["leaderTimeunitsAllocation"]), int(d["validatorTimeunitsAllocation"])
    rot = [int(r) for r in d["rotations"]]
    reserve = 0
    for k in range(int(d["appealRounds"])):
        bond = round_fee(_vpr((k + 1) * 2), rot[k + 1] + 1, L, V) * (cap if cap > 0 else 1)
        reserve += bond + bond // 2
    overlay = 0 if overlay_bps == 0 else taxable * overlay_bps // (10000 - overlay_bps)
    leader_rounds = sum(r + 1 for r in rot) + int(d["appealRounds"])
    execution = int(d["executionBudgetPerRound"]) * leader_rounds
    total = taxable + reserve + overlay + execution
    return {"time_units": tw, "taxable": taxable, "appeal_reserve": reserve, "overlay": overlay,
            "execution": execution, "leader_rounds": leader_rounds, "round_fees": total}


def fee_value(d: dict, overlay_bps: int = 1500) -> int:
    return round_fees(d, overlay_bps)["round_fees"] + int(d.get("totalMessageFees", 0))


PRESET_APPEAL_ROUNDS = {"low": 0, "standard": 1, "high": 2}           # genlayer CLI developer presets
TXKIT_APPEAL_ROUNDS = {"low": 1, "standard": 3, "high": 5}             # transaction-kit user postures (docs)
