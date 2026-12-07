"""Reproduce genlayer-fee-distribution-simulator path scenarios (pinned commit,
see Makefile) and check them three ways:
  1. the simulator's own 24-invariant checker
  2. an independent fee-pool conservation check
  3. sender cost == Phase 3 deposit model time-unit escrow (fee_math.py)
"""
import os, pathlib, sys, pytest

SIM = os.environ.get("SIM_DIR", str(pathlib.Path(__file__).resolve().parent.parent / "vendor" / "genlayer-fee-distribution-simulator"))
pytestmark = pytest.mark.skipif(not pathlib.Path(SIM, "src").exists(), reason="simulator not vendored (run `make vendor`)")
sys.path.insert(0, SIM)
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))


@pytest.fixture(scope="module")
def sweep():
    import sim_sweep
    paths, rows, fails, labels = sim_sweep.run(int(os.environ.get("SIM_MAX_LEN", "7")))
    return rows, labels


def test_path_count(sweep):
    rows, _ = sweep
    assert len(rows) == (484 if os.environ.get("SIM_MAX_LEN", "7") == "7" else len(rows))


def test_independent_pool_conservation(sweep):
    rows, _ = sweep
    bad = [r["path"] for r in rows if not r["pool_conserved_independent"]]
    assert not bad, bad[:3]


def test_sender_cost_equals_phase3_escrow(sweep):
    rows, _ = sweep
    bad = [(r["path"], r["sender_cost_tu"], r["phase3_escrow_tu"]) for r in rows if not r["escrow_equals_sender_cost"]]
    assert not bad, bad[:3]


def test_refunds_and_burns_non_negative(sweep):
    rows, _ = sweep
    assert all(r["sender_refund_tu"] >= 0 for r in rows)


def test_all_round_labels_exercised(sweep):
    _, labels = sweep
    assert {"NORMAL_ROUND", "APPEAL_VALIDATOR_SUCCESSFUL", "APPEAL_VALIDATOR_UNSUCCESSFUL", "APPEAL_LEADER_SUCCESSFUL",
            "APPEAL_LEADER_UNSUCCESSFUL", "APPEAL_LEADER_TIMEOUT_SUCCESSFUL", "LEADER_TIMEOUT"} <= set(labels)


def test_checker_returns_instead_of_raising():
    """FINDING F7: check_all_invariants returns (ok, violations); it does not raise.
    The simulator's own path tests wrap it in `except AssertionError`, so a False
    verdict is never seen.  This test documents the behaviour."""
    from src.fee_simulator.specification.invariants.checker import check_all_invariants
    import inspect
    src = inspect.getsource(check_all_invariants)
    assert "return" in src and "Tuple[bool, List[str]]" in str(inspect.signature(check_all_invariants))


@pytest.mark.xfail(strict=True, reason="FINDING F7: simulator invariant checker reports stale violations on every path (conservation_of_value refund term, validator-appeal bond expected with a leader component)")
def test_simulator_checker_clean(sweep):
    rows, _ = sweep
    assert all(r["invariants_ok"] for r in rows)
