// ABI fragments copied from genlayer-js 2.2.0 (MIT) so the probes can build raw addTransaction calldata.
export const FEES_DISTRIBUTION_COMPONENTS = [
  { name: 'leaderTimeunitsAllocation', type: 'uint256' },
  { name: 'validatorTimeunitsAllocation', type: 'uint256' },
  { name: 'appealRounds', type: 'uint256' },
  { name: 'executionBudgetPerRound', type: 'uint256' },
  { name: 'executionConsumed', type: 'uint256' },
  { name: 'totalMessageFees', type: 'uint256' },
  { name: 'rotations', type: 'uint256[]' },
  { name: 'maxPriceGenPerTimeUnit', type: 'uint256' },
  { name: 'storageFeeMaxGasPrice', type: 'uint256' },
  { name: 'receiptFeeMaxGasPrice', type: 'uint256' },
];
export const MESSAGE_FEE_ALLOCATION_COMPONENTS = [
  { name: 'messageType', type: 'uint8' },
  { name: 'onAcceptance', type: 'bool' },
  { name: 'parentIndex', type: 'uint256' },
  { name: 'recipient', type: 'address' },
  { name: 'callKey', type: 'bytes32' },
  { name: 'budget', type: 'uint256' },
  { name: 'feeParams', type: 'bytes' },
];
export const ADD_TRANSACTION_ABI = [{
  type: 'function', name: 'addTransaction', stateMutability: 'payable', outputs: [],
  inputs: [{ name: '_params', type: 'tuple', components: [
    { name: 'sender', type: 'address' },
    { name: 'recipient', type: 'address' },
    { name: 'numOfInitialValidators', type: 'uint256' },
    { name: 'maxRotations', type: 'uint256' },
    { name: 'validUntil', type: 'uint256' },
    { name: 'saltNonce', type: 'uint256' },
    { name: 'userValue', type: 'uint256' },
    { name: 'feesDistribution', type: 'tuple', components: FEES_DISTRIBUTION_COMPONENTS },
    { name: 'txCalldata', type: 'bytes' },
    { name: 'messageAllocations', type: 'tuple[]', components: MESSAGE_FEE_ALLOCATION_COMPONENTS },
  ] }],
}];
export const FEE_MANAGER_ABI = [
  ...['GENPerTimeUnit', 'storageUnitPrice', 'quoteGasPrice', 'receiptWrapperBytes'].map((name) => ({ type: 'function', name, stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] })),
  { type: 'function', name: 'useChainDerivedReceiptPrice', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'estimateProposeReceiptGas', stateMutability: 'view', inputs: [{ name: '_receiptBytes', type: 'uint256' }], outputs: [{ name: '', type: 'uint256' }] },
  { type: 'function', name: 'calculateRoundFees', stateMutability: 'view', inputs: [
    { name: '_feesDistribution', type: 'tuple', components: FEES_DISTRIBUTION_COMPONENTS },
    { name: '_numOfValidators', type: 'uint256' }, { name: 'round', type: 'uint256' }], outputs: [{ name: 'totalFeesToPay', type: 'uint256' }] },
];
// Revert selectors known to genlayer-js 2.2.0 (KNOWN_REVERT_SELECTOR_NAMES) plus ones resolved during this study.
export const KNOWN_SELECTORS = {
  '0x8d53e553': 'InsufficientFees',
  '0xb4132db3': 'MaxPriceExceeded',
  '0x57df8523': 'ExecutionBudgetExceeded',
  '0x305e533c': 'BudgetTooLow',
  '0xa70732ee': 'RollupBudgetBelowFloor',
  '0x632be5a1': 'FeeValueMustBeNonZero',
  '0x024e1a36': 'TooFewValidatorsForAdmission',
};
