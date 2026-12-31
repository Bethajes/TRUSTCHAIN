import { connectorsForWallets } from '@rainbow-me/rainbowkit';
import { injectedWallet, metaMaskWallet, walletConnectWallet } from '@rainbow-me/rainbowkit/wallets';
import { createConfig, http } from 'wagmi';
import { baseSepolia, foundry } from 'wagmi/chains';

/** Without a WalletConnect project id only browser wallets (including the MetaMask extension) are offered. */
const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? '';

export const wagmiConfig = createConfig({
  chains: [baseSepolia, foundry],
  connectors: connectorsForWallets(
    [{ groupName: 'Wallets', wallets: projectId ? [metaMaskWallet, walletConnectWallet, injectedWallet] : [injectedWallet] }],
    { appName: 'TrustChain', projectId: projectId || 'unused' },
  ),
  transports: {
    [baseSepolia.id]: http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL || undefined),
    [foundry.id]: http(),
  },
  ssr: true,
});

export type SupportedChainId = (typeof wagmiConfig)['chains'][number]['id'];
export const explorerTx = (chainId: number, hash: string) =>
  chainId === baseSepolia.id ? `${baseSepolia.blockExplorers.default.url}/tx/${hash}` : null;
