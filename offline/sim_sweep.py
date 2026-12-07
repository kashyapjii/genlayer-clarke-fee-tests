"""Reproduce the official fee-distribution simulator's path scenarios and
check its invariants, then cross-check its sender economics against the
Phase 3 deposit model in fee_math.py.

    SIM_DIR=/path/to/genlayer-fee-distribution-simulator python sim_sweep.py [max_len]

Writes ../results/simulator_sweep.json and ../results/simulator_sweep.csv
"""
import csv, json, os, sys, pathlib, collections

SIM_DIR = os.environ.get("SIM_DIR", str(pathlib.Path(__file__).resolve().parent.parent / "vendor" / "genlayer-fee-distribution-simulator"))
sys.path.insert(0, SIM_DIR)
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))

from src.fee_simulator.core.path_to_transaction import path_to_transaction_results  # noqa: E402
from src.fee_simulator.core.transaction_processing import process_transaction  # noqa: E402
from src.fee_simulator.core.round_labeling import label_rounds  # noqa: E402
from src.fee_simulator.specification.invariants.checker import check_all_invariants  # noqa: E402
from src.fee_simulator.specification.state_machine.graph import TRANSACTION_GRAPH  # noqa: E402
from src.fee_simulator.specification.state_machine.path_analysis.path_generator import generate_all_paths  # noqa: E402
from src.fee_simulator.specification.state_machine.path_analysis.path_types import PathConstraints  # noqa: E402
from src.fee_simulator.metrics.aggregated import compute_agg_costs, compute_agg_earnings, compute_agg_appealant_burnt  # noqa: E402
from src.fee_simulator.core.refunds import compute_sender_refund  # noqa: E402
from fee_math import round_fees  # noqa: E402

LEADER, VALIDATOR = 100, 200   # = genlayer-js default leader/validator time-unit allocation


def addresses(n=2000):
    # deterministic addresses so results are byte-for-byte reproducible
    return ["0x" + f"{i:040x}" for i in range(1, n + 1)]


def run(max_len: int = 7):
    addrs = addresses()
    sender, appellant = addrs[-1], addrs[-2]
    paths = generate_all_paths(TRANSACTION_GRAPH, PathConstraints(min_length=3, max_length=max_len))
    rows, fails, label_counter = [], [], collections.Counter()
    for p in paths:
        tr, budget = path_to_transaction_results(path=p, addresses=addrs, sender_address=sender, appealant_address=appellant,
                                                 leader_timeout=LEADER, validators_timeout=VALIDATOR)
        labels = label_rounds(tr)
        events, _ = process_transaction(addrs, tr, budget)
        ok, errs = check_all_invariants(events, budget, tr, labels)
        label_counter.update(labels)
        by_role = collections.defaultdict(lambda: collections.Counter())
        for e in events:
            if e.role:
                by_role[e.role].update({"cost": e.cost, "earned": e.earned, "burned": e.burned, "slashed": e.slashed})
        # independent re-check: every unit paid in is either earned by someone (sender refund included) or burned from an appellant bond
        costs, earned, app_burn = compute_agg_costs(events), compute_agg_earnings(events), compute_agg_appealant_burnt(events)
        sender_earned = sum(e.earned for e in events if e.address == sender)
        checker_refund = compute_sender_refund(sender, events, budget, labels)
        pool_conserved = costs == earned + app_burn
        inv_names = sorted({e.split(":")[0] for e in errs})
        sender_cost = by_role["SENDER"]["cost"]; sender_refund = by_role["SENDER"]["earned"]
        appellant_cost = by_role["APPEALANT"]["cost"]; appellant_earned = by_role["APPEALANT"]["earned"]
        rot = list(budget.rotations)
        # Phase 3 deposit model: time units escrowed for appealRounds + rotations
        ar = budget.appealRounds
        rot_shape_ok = len(rot) == ar + 1
        rot_p3 = (rot + [0] * (ar + 1))[: ar + 1]   # Phase 3 requires len(rotations) == appealRounds + 1
        # Phase 3 time-unit escrow at price 1, no overlay, no execution budget:
        # taxable work + 1.5x successful-appeal profit reserve per appeal round
        model_tu = round_fees({"leaderTimeunitsAllocation": LEADER, "validatorTimeunitsAllocation": VALIDATOR,
                               "appealRounds": ar, "rotations": rot_p3, "maxPriceGenPerTimeUnit": 1,
                               "executionBudgetPerRound": 0}, overlay_bps=0)["round_fees"]
        row = {
            "path": " > ".join(p[1:-1]), "length": len(p), "appeal_rounds": budget.appealRounds, "rotations": rot, "rotations_shape_matches_phase3": rot_shape_ok,
            "labels": " | ".join(labels), "invariants_ok": bool(ok), "invariant_errors": "; ".join(errs)[:300],
            "sender_cost_tu": sender_cost, "sender_refund_tu": sender_refund, "sender_net_tu": sender_cost - sender_refund,
            "appellant_bond_tu": appellant_cost, "appellant_earned_tu": appellant_earned,
            "pool_conserved_independent": pool_conserved, "sender_earned_tu": sender_earned, "checker_sender_refund_tu": checker_refund, "violated_invariants": ",".join(inv_names),
            "phase3_escrow_tu": model_tu,
            "escrow_equals_sender_cost": model_tu == sender_cost,
        }
        rows.append(row)
        if not ok:
            fails.append(row)
    return paths, rows, fails, label_counter


if __name__ == "__main__":
    max_len = int(sys.argv[1]) if len(sys.argv) > 1 else 7
    paths, rows, fails, labels = run(max_len)
    out = pathlib.Path(__file__).resolve().parent.parent / "results"
    out.mkdir(exist_ok=True)
    summary = {
        "simulator_dir": SIM_DIR, "max_path_length": max_len, "paths": len(rows), "invariant_failures": len(fails),
        "leader_timeunits": LEADER, "validator_timeunits": VALIDATOR,
        "round_label_coverage": dict(labels),
        "appeal_round_histogram": dict(collections.Counter(r["appeal_rounds"] for r in rows)),
        "independent_pool_conservation_holds": sum(1 for r in rows if r["pool_conserved_independent"]),
        "violations_by_invariant": dict(collections.Counter(n for r in rows for n in r["violated_invariants"].split(",") if n)),
        "checker_refund_zero_while_sender_earned": sum(1 for r in rows if r["checker_sender_refund_tu"] == 0 and r["sender_earned_tu"] > 0),
        "rotations_shape_mismatches": sum(1 for r in rows if not r["rotations_shape_matches_phase3"]),
        "phase3_escrow_equals_sim_sender_cost": sum(1 for r in rows if r['escrow_equals_sender_cost']),
        "max_sender_net_tu": max(r["sender_net_tu"] for r in rows),
        "min_sender_refund_tu": min(r["sender_refund_tu"] for r in rows),
        "appellant_successful_ratio_samples": sorted({round(r["appellant_earned_tu"] / r["appellant_bond_tu"], 3) for r in rows if r["appellant_bond_tu"]})[:12],
    }
    (out / "simulator_sweep.json").write_text(json.dumps({"summary": summary, "rows": rows}, indent=1))
    with open(out / "simulator_sweep.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader(); [w.writerow(r) for r in rows]
    print(json.dumps(summary, indent=1))
