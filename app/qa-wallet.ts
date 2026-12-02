import { privateKeyToAccount } from 'viem/accounts';

export function readQaWallet(environment = process.env) {
  const configured = (environment.HSP_QA_PRIVATE_KEY || environment.wallet || '').trim();
  const key = /^(?:0x)?([0-9a-fA-F]{64})$/.exec(configured)?.[1];
  if (key) {
    try {
      return privateKeyToAccount(`0x${key}`);
    } catch {
      // Avoid including library errors that could echo key material.
    }
  }
  throw new Error('Configure a valid test wallet locally as HSP_QA_PRIVATE_KEY or wallet');
}
