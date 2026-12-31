import type { BrowserContext, Page } from '@playwright/test';
import { mnemonicToAccount } from 'viem/accounts';

export const RPC = 'http://127.0.0.1:8545';
const MNEMONIC = 'test test test test test test test test test test test junk';
export const accountOf = (index: number) => mnemonicToAccount(MNEMONIC, { addressIndex: index }).address;

/**
 * Puts a browser wallet on the page. It asks Anvil to sign with one of its test accounts, so real signatures and
 * real transactions are used. `window.testWallet` lets a test reject requests, switch the network or the account.
 */
export async function installWallet(context: BrowserContext, address: string) {
  await context.addInitScript(
    ({ address, rpc }) => {
      const listeners = new Map<string, Set<(v: unknown) => void>>();
      const emit = (event: string, value: unknown) => listeners.get(event)?.forEach((f) => f(value));
      const state = {
        address,
        chainId: sessionStorage.getItem('wallet-chain') ?? '0x7a69',
        reject: false,
        setChain(chainId: string) {
          state.chainId = chainId;
          sessionStorage.setItem('wallet-chain', chainId);
          emit('chainChanged', chainId);
        },
        setAccount(next: string) {
          state.address = next;
          emit('accountsChanged', [next]);
        },
      };
      const rpcCall = async (method: string, params: unknown) => {
        const res = await fetch(rpc, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: params ?? [] }),
        });
        const { result, error } = await res.json();
        if (error) throw Object.assign(new Error(error.message), { code: error.code, data: error.data });
        return result;
      };
      const asks = ['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v4'];
      const provider = {
        isMetaMask: false,
        async request({ method, params }: { method: string; params?: unknown[] }) {
          if (method === 'eth_requestAccounts') {
            sessionStorage.setItem('wallet-connected', '1');
            return [state.address];
          }
          if (method === 'eth_accounts') return sessionStorage.getItem('wallet-connected') ? [state.address] : [];
          if (method === 'eth_chainId') return state.chainId;
          if (method === 'wallet_switchEthereumChain') {
            state.setChain((params![0] as { chainId: string }).chainId);
            return null;
          }
          if (method.startsWith('wallet_')) throw Object.assign(new Error('Unsupported'), { code: 4200 });
          if (asks.includes(method) && state.reject) throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
          return rpcCall(method, params);
        },
        on(event: string, f: (v: unknown) => void) {
          if (!listeners.has(event)) listeners.set(event, new Set());
          listeners.get(event)!.add(f);
        },
        removeListener(event: string, f: (v: unknown) => void) {
          listeners.get(event)?.delete(f);
        },
      };
      Object.assign(window, { ethereum: provider, testWallet: state });
    },
    { address, rpc: RPC },
  );
}

export async function signIn(page: Page, path = '/login', connected = false) {
  await page.goto(path);
  if (!connected) {
    await page.getByRole('button', { name: 'Connect wallet' }).first().click({ timeout: 15_000 });
    await page.getByTestId('rk-wallet-option-injected').click({ timeout: 15_000 });
  }
  await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
}
