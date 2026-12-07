// Shared helpers for the live Clarke runner.
import fs from 'fs';
import { createClient, createAccount, isSuccessful } from 'genlayer-js';
import { testnetClarke, studionet } from 'genlayer-js/chains';
import { createPublicClient, http, formatEther } from 'viem';

export const EXPLORER = 'https://scan.testnet-chain.genlayer.com';
export const RPC = 'https://rpc.testnet-chain.genlayer.com';
export const J = (o, s) => JSON.stringify(o, (k, v) => (typeof v === 'bigint' ? v.toString() : v), s);
export const pc = createPublicClient({ transport: http(RPC) });

// Private key comes from env (GL_PRIVATE_KEY) or an encrypted keystore (GL_KEYSTORE + GL_KEYSTORE_PW_FILE).
export async function loadAccount() {
  if (process.env.GL_PRIVATE_KEY) return createAccount(process.env.GL_PRIVATE_KEY);
  const ks = process.env.GL_KEYSTORE, pwf = process.env.GL_KEYSTORE_PW_FILE;
  if (!ks || !pwf) throw new Error('Set GL_PRIVATE_KEY or GL_KEYSTORE + GL_KEYSTORE_PW_FILE');
  const { Wallet } = await import('ethers');
  const w = await Wallet.fromEncryptedJson(fs.readFileSync(ks, 'utf8'), fs.readFileSync(pwf, 'utf8').trim());
  return createAccount(w.privateKey);
}

export function clarkeClient(account) { return createClient({ chain: testnetClarke, account }); }
export function studioClient(account) { return createClient({ chain: studionet, account }); }
export { isSuccessful, testnetClarke, studionet, formatEther };

export async function balance(addr) { return pc.getBalance({ address: addr }); }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
