"""Checks on the recorded live matrix (results/live_state.bradbury-phase3.json)."""
import json, pathlib

ST = json.loads((pathlib.Path(__file__).resolve().parent.parent / "results" / "live_state.bradbury-phase3.json").read_text())
TX = {t["id"]: t for t in ST["txs"]}
SETTLED = [t for t in ST["txs"] if t.get("status") in ("FINALIZED", "CANCELED") and t.get("refund") is not None]


def test_matrix_settled():
    assert len(SETTLED) == 16 and all(t["status"] in ("FINALIZED", "CANCELED") for t in SETTLED)


def test_refund_never_exceeds_what_was_paid():
    for t in SETTLED:
        paid = int(t["feeValue"]) + int((t.get("appeal") or {}).get("charge", 0))
        assert 0 <= int(t["refund"]) <= paid, t["id"]
        assert int(t["consumed"]) == paid - int(t["refund"])


def test_finalized_txs_consume_a_tiny_fixed_amount():
    for t in SETTLED:
        if t["status"] == "FINALIZED":
            assert 2_400_000_000_000 < int(t["consumed"]) < 2_600_000_000_000, t["id"]


def test_overfunding_is_refunded():
    assert TX["E02"]["consumed"] == TX["P03"]["consumed"]


def test_expired_valid_until_cancelled_with_full_refund():
    for i in ("E03", "E04"):
        assert TX[i]["status"] == "CANCELED" and TX[i]["refund"] == TX[i]["feeValue"] and TX[i]["consumed"] == "0"


def test_appeal_posture_changes_upfront_charge_not_final_cost():
    w01, p01 = TX["W01"], TX["P01"]
    assert int(w01["appeal"]["charge"]) > 10**15 and int(p01["appeal"]["charge"]) == 9870
    assert w01["consumed"] == p01["consumed"]


def test_sdk_refusals():
    assert TX["E05"]["decoded"]["name"] == "MaxPriceExceeded" and TX["E05"]["evmHash"]      # broadcast, reverted on-chain
    assert TX["E06"]["decoded"]["name"] == "InsufficientFees" and not TX["E06"].get("evmHash")  # refused before broadcast
