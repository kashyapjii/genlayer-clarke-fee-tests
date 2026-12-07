# GenLayer Clarke fee tests
SIM_REPO   ?= https://github.com/genlayerlabs/genlayer-fee-distribution-simulator.git
SIM_COMMIT ?= 101c31ea73c393ff1de546bdadf4addd520a56cd
SIM_DIR    ?= $(CURDIR)/vendor/genlayer-fee-distribution-simulator
PY         ?= python3
NETWORK    ?= bradbury
export SIM_DIR

.PHONY: test vendor deps sweep report check-report live-submit live-collect parity gates

deps:
	$(PY) -m pip install -q -r requirements-dev.txt

vendor:
	@if [ ! -d $(SIM_DIR)/.git ]; then git clone -q $(SIM_REPO) $(SIM_DIR); fi
	git -C $(SIM_DIR) fetch -q origin $(SIM_COMMIT) 2>/dev/null || true
	git -C $(SIM_DIR) checkout -q $(SIM_COMMIT)

# Offline suite: deposit model vs recorded live FeeManager values, CLI presets,
# and the official simulator sweep.  No network, no keys.
test: vendor
	$(PY) -m pytest -q offline
	$(PY) tools/report.py --check
	@for f in live/*.mjs; do node --check $$f || exit 1; done

sweep: vendor
	cd offline && $(PY) sim_sweep.py 7

report:
	$(PY) tools/report.py

# Read-only live checks (no key needed)
parity:
	node live/parity.mjs
gates:
	node live/gate_probes.mjs --network $(NETWORK)

# Live matrix (spends testnet GEN). Needs GL_PRIVATE_KEY or GL_KEYSTORE + GL_KEYSTORE_PW_FILE.
live-submit:
	node live/run_matrix.mjs submit --network $(NETWORK)
live-collect:
	node live/run_matrix.mjs collect --network $(NETWORK) --finalize
	$(PY) tools/report.py
