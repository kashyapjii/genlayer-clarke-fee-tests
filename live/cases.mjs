// The test matrix.  Every case is one transaction (or one deliberately refused
// submission).  `fees` builds the estimate options from the live policy;
// `expect` is what the docs say should happen, so the report can mark PASS/FAIL.
export const WEB_URL = 'https://example.com';

export const PRESETS = { low: 0n, standard: 1n, high: 2n }; // genlayer CLI developer presets

export function cases({ contract, self }) {
  return [
    // --- happy paths by fee category --------------------------------------
    { id: 'W01', group: 'category', method: 'set_small', args: ['hello'], preset: 'low', expect: 'FINISHED_WITH_RETURN', why: 'cheapest write: receipt + one small storage slot' },
    { id: 'W02', group: 'category', method: 'set_blob', args: [1000], preset: 'low', expect: 'FINISHED_WITH_RETURN', why: '1 KB storage write' },
    { id: 'W03', group: 'category', method: 'set_blob', args: [15000], preset: 'low', expect: 'FINISHED_WITH_RETURN', why: '15 KB storage write: storage should scale with bytes' },
    { id: 'W04', group: 'category', method: 'llm_word', args: [], preset: 'low', expect: 'FINISHED_WITH_RETURN', why: 'one LLM call under strict_eq (nondeterministic work)' },
    { id: 'W05', group: 'category', method: 'web_len', args: [WEB_URL], preset: 'low', expect: 'FINISHED_WITH_RETURN', why: 'one web render under strict_eq (nondeterministic work)' },
    { id: 'W06', group: 'category', method: 'fail', args: [], preset: 'low', expect: 'FINISHED_WITH_ERROR', why: 'contract UserError: consensus fees still consumed' },
    { id: 'W07', group: 'messages', method: 'ping', args: [contract], preset: 'low', messageFees: 'measured', expect: 'FINISHED_WITH_RETURN', why: 'emits one internal on-acceptance message, message budget funded' },
    { id: 'W08', group: 'messages', method: 'ping', args: [contract], preset: 'low', messageFees: 0n, expect: 'FINISHED_WITH_ERROR|MessageBudget', why: 'emits a message with totalMessageFees = 0 (unfunded child)' },
    // --- appeal posture ----------------------------------------------------
    { id: 'P01', group: 'posture', method: 'set_small', args: ['standard'], preset: 'standard', expect: 'FINISHED_WITH_RETURN', why: 'CLI standard preset = 1 funded appeal round' },
    { id: 'P02', group: 'posture', method: 'set_small', args: ['high'], preset: 'high', expect: 'FINISHED_WITH_RETURN', why: 'CLI high preset = 2 funded appeal rounds' },
    { id: 'P03', group: 'posture', method: 'set_small', args: ['sdkdefault'], preset: 'sdk-default', expect: 'FINISHED_WITH_RETURN', why: 'estimateTransactionFees({}) with omitted rotations funds maxRotations (3) per round' },
    // --- budget edges ------------------------------------------------------
    { id: 'E01', group: 'edge', method: 'set_blob', args: [15000], preset: 'low', executionBudget: 'floor', expect: 'error', why: 'execution budget at the policy floor for a 15 KB write' },
    { id: 'E02', group: 'edge', method: 'set_small', args: ['over'], preset: 'low', feeMultiplier: 10n, expect: 'FINISHED_WITH_RETURN', why: 'feeValue 10x the quote: is the surplus refunded?' },
    { id: 'E03', group: 'edge', method: 'set_small', args: ['expired'], preset: 'low', validUntilOffset: -3600, expect: 'not executed', why: 'validUntil one hour in the past (docs: latest activation time)' },
    { id: 'E04', group: 'edge', method: 'set_small', args: ['nearexpiry'], preset: 'low', validUntilOffset: 20, expect: 'FINISHED_WITH_RETURN|not executed', why: 'validUntil 20 s ahead: races activation' },
    { id: 'E05', group: 'edge', method: 'set_small', args: ['rcpt'], preset: 'low', receiptCapBelow: true, expect: 'MaxPriceExceeded', why: 'receipt price ceiling 1 wei below live price, sent through the SDK' },
    { id: 'E06', group: 'edge', method: 'set_small', args: ['under'], preset: 'low', feeDelta: -1n, expect: 'InsufficientFees', why: 'feeValue = quote - 1 wei, sent through the SDK' },
  ];
}
