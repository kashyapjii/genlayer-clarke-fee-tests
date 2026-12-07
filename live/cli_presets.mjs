// genlayer CLI preset behaviour on testnet-clarke (read-only).
//   GENLAYER_CLI="npx genlayer" node live/cli_presets.mjs <contract-address>   -> results/cli_presets.json
// Requires the CLI's active network to be testnet-clarke (genlayer network set testnet-clarke).
import { execSync } from 'child_process';
import fs from 'fs';
const CLI = process.env.GENLAYER_CLI || 'npx genlayer';
const CWD = process.env.GENLAYER_CLI_CWD || process.cwd();
const profile = new URL('../fee-profile.studio.json', import.meta.url).pathname;
const contract = process.argv[2] || '0x3686d82081a0398196822CA2149D0569110001ad';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function run(args) {
  try {
    const out = execSync(`${CLI} ${args} 2>&1`, { cwd: CWD, encoding: 'utf8', timeout: 60000 });
    const i = out.indexOf('{');
    return { ok: true, json: JSON.parse(out.slice(i)) };
  } catch (e) {
    const s = String(e.stdout || e.message);
    const m = s.match(/shortMessage: '([^']+)'/) || s.match(/(gen_call[^\n']*)/);
    return { ok: false, error: m ? m[1] : s.slice(-300) };
  }
}
const rows = [];
const cases = [
  ['no profile, --fee-preset low', 'estimate-fees --fee-preset low --json'],
  ['no profile, --fee-preset high', 'estimate-fees --fee-preset high --json'],
  ['deploy profile, low', `estimate-fees --fee-profile ${profile} --fee-preset low --json`],
  ['deploy profile, standard', `estimate-fees --fee-profile ${profile} --fee-preset standard --json`],
  ['deploy profile, high', `estimate-fees --fee-profile ${profile} --fee-preset high --json`],
  ['deploy profile, --appeal-rounds 5', `estimate-fees --fee-profile ${profile} --appeal-rounds 5 --json`],
  ['method profile (set_small), standard', `estimate-fees ${contract} set_small --args hi --fee-profile ${profile} --fee-preset standard --json`],
];
for (const [name, args] of cases) {
  let r; for (let i = 0; i < 4; i++) { r = run(args); if (r.ok || !/Rate Limit|unknown RPC/i.test(r.error)) break; await sleep(5000); }
  const d = r.json?.distribution;
  rows.push({ case: name, command: `genlayer ${args.replace(profile, 'fee-profile.studio.json')}`, ok: r.ok, feeValue: r.json?.feeValue ?? null, appealRounds: d?.appealRounds ?? null, rotations: d?.rotations ?? null, executionBudgetPerRound: d?.executionBudgetPerRound ?? null, error: r.error ?? null });
  console.log(name, '->', r.ok ? `${r.json.feeValue} ar=${d.appealRounds} rot=${JSON.stringify(d.rotations)}` : r.error);
  await sleep(2500);
}
fs.writeFileSync(new URL('../results/cli_presets.json', import.meta.url), JSON.stringify({ network: 'testnet-clarke', cli: 'genlayer 0.40.3', ranAt: new Date().toISOString(), rows }, null, 1));
