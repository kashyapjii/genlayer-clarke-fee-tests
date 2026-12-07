import fs from 'fs';
import { decodeAbiParameters } from 'viem';
const here = new URL('.', import.meta.url).pathname;
const DOC = JSON.parse(fs.readFileSync(here + 'error_selectors.json', 'utf8'));
// Pull the revert data hex out of any viem / RPC error chain.
export function revertData(err) {
  const seen = new Set(); const stack = [err];
  while (stack.length) {
    const e = stack.pop(); if (!e || typeof e !== 'object' || seen.has(e)) continue; seen.add(e);
    for (const k of ['data', 'raw']) if (typeof e[k] === 'string' && /^0x[0-9a-fA-F]{8}/.test(e[k])) return e[k];
    if (e.data && typeof e.data === 'object' && typeof e.data.data === 'string') return e.data.data;
    stack.push(e.cause, e.error, e.data);
  }
  const m = String(err?.message || err).match(/0x[0-9a-fA-F]{8,}/); return m ? m[0] : null;
}
export function decodeRevert(hex) {
  if (!hex) return { selector: null, name: 'no-revert-data' };
  const sel = hex.slice(0, 10).toLowerCase();
  const d = DOC[sel] || (sel === '0x024e1a36' ? { sig: 'TooFewValidatorsForAdmission(uint256,uint256)', meaning: 'Not enough active validators to admit a transaction' } : null);
  const out = { selector: sel, name: d ? d.sig.split('(')[0] : 'unknown', signature: d?.sig || null, meaning: d?.meaning || null, args: [] };
  if (d) {
    const types = d.sig.slice(d.sig.indexOf('(') + 1, -1).split(',').filter(Boolean);
    try { out.args = decodeAbiParameters(types.map((t) => ({ type: t })), '0x' + hex.slice(10)).map(String); } catch {}
  }
  return out;
}
