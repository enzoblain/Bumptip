import { createContext } from "preact";
import { useContext } from "preact/hooks";
import type { Wallet } from "./wallet.ts";

/** The connected account, shared by every page. */
export const WalletContext = createContext<{
  wallet: Wallet | null;
  setWallet(wallet: Wallet | null): void;
}>({ wallet: null, setWallet: () => {} });

/** Returns the connected account and how to change it. */
export const useWallet = () => useContext(WalletContext);
