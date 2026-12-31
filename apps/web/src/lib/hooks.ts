'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import type { Abi, Address, Hex } from 'viem';
import { createSiweMessage } from 'viem/siwe';
import { useAccount, useConfig } from 'wagmi';
import { getPublicClient, getWalletClient, signMessage, switchChain } from 'wagmi/actions';
import { api, ApiError, type AppConfig, type Directory, type Me } from './api';
import { errorMessage } from './errors';
import { same } from './format';
import type { SupportedChainId } from './wagmi';

export const useAppConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: () => api.get<AppConfig>('/config'), staleTime: 60_000 });

/** null means "signed out"; undefined means "not known yet". */
export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: () =>
      api.get<Me>('/me').catch((e) => {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }),
    staleTime: 30_000,
  });

export const useDirectory = () =>
  useQuery({ queryKey: ['directory'], queryFn: () => api.get<Directory>('/directory'), staleTime: 60_000 });

/** Sign-In with Ethereum for the connected wallet. */
export function useSignIn() {
  const config = useConfig();
  const { address } = useAccount();
  const client = useQueryClient();
  const { data: app } = useAppConfig();
  return useCallback(async () => {
    if (!address || !app) throw new Error('Connect a wallet first.');
    const { nonce } = await api.post<{ nonce: string }>('/auth/nonce');
    const message = createSiweMessage({
      address,
      chainId: app.chainId,
      domain: window.location.host,
      uri: window.location.origin,
      nonce,
      version: '1',
      statement: 'Sign in to TrustChain. This request costs no gas and moves no funds.',
      expirationTime: new Date(Date.now() + 10 * 60_000),
    });
    const signature = await signMessage(config, { message });
    await api.post('/auth/verify', { message, signature });
    await client.resetQueries();
  }, [address, app, client, config]);
}

/** Runs an async action with a busy flag, and shows failures as a toast. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T>(action: () => Promise<T>, success?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const result = await action();
      if (success) toast.success(success);
      return result;
    } catch (error) {
      toast.error(errorMessage(error));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, run };
}

export interface Call {
  label: string;
  address: Address;
  abi: Abi | readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
  tradeId?: string;
}

/**
 * Sends a contract call: checks the wallet and network, simulates it to get a readable reason if it would fail,
 * and reports success only after the configured number of confirmations.
 */
export function useSend() {
  const config = useConfig();
  const client = useQueryClient();
  const { data: app } = useAppConfig();
  const { data: me } = useMe();
  const { address, chainId } = useAccount();

  return useCallback(
    async (call: Call): Promise<Hex> => {
      if (!app) throw new Error('The network settings are still loading.');
      if (!address) throw new Error('Connect your wallet first.');
      if (me && !same(me.address, address))
        throw new Error('Your wallet is on a different account than your session. Switch the account or sign in again.');
      const target = app.chainId as SupportedChainId;
      if (chainId !== target) await switchChain(config, { chainId: target });
      const publicClient = getPublicClient(config, { chainId: target })!;
      const wallet = await getWalletClient(config, { chainId: target });
      const { request } = await publicClient.simulateContract({
        account: address,
        address: call.address,
        abi: call.abi as Abi,
        functionName: call.functionName,
        args: call.args ?? [],
      });
      const id = toast.loading(`${call.label}: confirm in your wallet`);
      try {
        const hash = await wallet.writeContract(request as never);
        toast.loading(`${call.label}: waiting for the network`, { id });
        // Tracking is a convenience; losing it must not hide a transaction that was sent.
        await api.post('/transactions', { hash, action: call.label, tradeId: call.tradeId }).catch(() => undefined);
        const receipt = await publicClient.waitForTransactionReceipt({ hash, confirmations: app.confirmations, timeout: 180_000 });
        if (receipt.status !== 'success') throw new Error(`${call.label} failed on-chain. Nothing was changed.`);
        toast.success(`${call.label}: confirmed`, { id });
        // The indexer follows a moment behind the chain.
        for (const delay of [500, 2500, 6000]) setTimeout(() => void client.invalidateQueries(), delay);
        return receipt.transactionHash;
      } catch (error) {
        toast.dismiss(id);
        if ((error as Error).name === 'WaitForTransactionReceiptTimeoutError')
          throw new Error(`${call.label} is taking longer than usual. Follow it on the Wallet page before sending it again.`);
        throw error;
      }
    },
    [address, app, chainId, client, config, me],
  );
}
