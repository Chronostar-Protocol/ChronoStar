"use client";

import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from "react";
import { getPublicKey, isConnected, getNetworkDetails } from "@stellar/freighter-api";
import { NETWORK_PASSPHRASE } from "./network";

export interface WalletState {
  address: string | null;
  isConnected: boolean;
  network: string | null;
  networkPassphrase: string | null;
  isNetworkMismatch: boolean;
  /**
   * Increments each time the active network changes. Consumers can include
   * this in `useEffect` / `useQuery` dependency arrays to invalidate cached
   * reads that are scoped to the previous network (#638).
   */
  networkKey: number;
  connect: () => Promise<void>;
  disconnect: () => void;
}

const WalletContext = createContext<WalletState>({
  address: null,
  isConnected: false,
  network: null,
  networkPassphrase: null,
  isNetworkMismatch: false,
  networkKey: 0,
  connect: async () => {},
  disconnect: () => {},
});

export function WalletProvider({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState<string | null>(null);
  const [network, setNetwork] = useState<string | null>(null);
  const [networkPassphrase, setNetworkPassphrase] = useState<string | null>(null);
  const [isNetworkMismatch, setIsNetworkMismatch] = useState<boolean>(false);
  // Bumped each time the active network passphrase changes so consumers can
  // drop cached reads that are scoped to the previous network (#638).
  const [networkKey, setNetworkKey] = useState<number>(0);
  const prevNetworkPassphraseRef = useRef<string | null>(null);

  const checkNetwork = useCallback((passphrase: string | null) => {
    if (!passphrase) {
      setIsNetworkMismatch(false);
      return;
    }
    const mismatch = passphrase !== NETWORK_PASSPHRASE;
    setIsNetworkMismatch(mismatch);
  }, []);

  const syncWalletState = useCallback(async () => {
    try {
      const connected = await isConnected();
      if (!connected) {
        setAddress(null);
        setNetwork(null);
        setNetworkPassphrase(null);
        setIsNetworkMismatch(false);
        prevNetworkPassphraseRef.current = null;
        return;
      }

      // Fetch both account and network in parallel so they are applied together
      // in the same React commit, preventing a window where the address reflects
      // the new account but the network passphrase is still from the old one (#638).
      const [pubKey, details] = await Promise.allSettled([
        getPublicKey(),
        getNetworkDetails(),
      ]);

      setAddress(pubKey.status === "fulfilled" ? (pubKey.value || null) : null);

      if (
        details.status === "fulfilled" &&
        details.value &&
        !(details.value as { error?: unknown }).error
      ) {
        const passphrase = details.value.networkPassphrase || null;
        setNetwork(details.value.network || null);
        setNetworkPassphrase(passphrase);
        checkNetwork(passphrase);
        if (passphrase !== prevNetworkPassphraseRef.current) {
          prevNetworkPassphraseRef.current = passphrase;
          setNetworkKey((k) => k + 1);
        }
      }
    } catch {
      setAddress(null);
      setIsNetworkMismatch(false);
    }
  }, [checkNetwork]);

  useEffect(() => {
    syncWalletState();

    // 1. Freighter WatchWalletChanges utility (if present)
    // Always call syncWalletState on any change so account and network are
    // refreshed together as one coherent transition (#638).
    let watcher: any = null;
    try {
      const freighter = require("@stellar/freighter-api");
      if (freighter?.WatchWalletChanges) {
        watcher = new freighter.WatchWalletChanges(1000);
        watcher.watch((_changes: unknown) => {
          syncWalletState();
        });
      }
    } catch {
      // Not in bundled environment
    }

    // 2. Custom DOM event listeners — always do a full sync so account and
    // network state are updated atomically regardless of which event fires (#638).
    const handleAccountChange = () => {
      syncWalletState();
    };

    const handleNetworkChange = () => {
      syncWalletState();
    };

    const handleFocus = () => {
      syncWalletState();
    };

    if (typeof window !== "undefined") {
      window.addEventListener("accountChanged", handleAccountChange);
      window.addEventListener("networkChanged", handleNetworkChange);
      window.addEventListener("freighter:accountChanged", handleAccountChange);
      window.addEventListener("freighter:networkChanged", handleNetworkChange);
      window.addEventListener("focus", handleFocus);
    }

    return () => {
      if (watcher && typeof watcher.stop === "function") {
        watcher.stop();
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("accountChanged", handleAccountChange);
        window.removeEventListener("networkChanged", handleNetworkChange);
        window.removeEventListener("freighter:accountChanged", handleAccountChange);
        window.removeEventListener("freighter:networkChanged", handleNetworkChange);
        window.removeEventListener("focus", handleFocus);
      }
    };
  }, [syncWalletState, checkNetwork]);

  const connect = useCallback(async () => {
    try {
      const pubKey = await getPublicKey();
      setAddress(pubKey || null);
      try {
        const details = await getNetworkDetails();
        if (details && !(details as { error?: unknown }).error) {
          setNetwork(details.network || null);
          setNetworkPassphrase(details.networkPassphrase || null);
          checkNetwork(details.networkPassphrase || null);
        }
      } catch {}
    } catch {
      setAddress(null);
    }
  }, [checkNetwork]);

  const disconnect = useCallback(() => {
    setAddress(null);
    setNetwork(null);
    setNetworkPassphrase(null);
    setIsNetworkMismatch(false);
  }, []);

  return (
    <WalletContext.Provider
      value={{
        address,
        isConnected: !!address,
        network,
        networkPassphrase,
        isNetworkMismatch,
        networkKey,
        connect,
        disconnect,
      }}
    >
      {isNetworkMismatch && (
        <div
          data-testid="network-mismatch-banner"
          className="bg-accent-red/90 text-white text-xs px-4 py-2 text-center font-medium sticky top-0 z-50 flex items-center justify-center gap-2"
        >
          <span>
            ⚠️ Wallet network mismatch: Connected to {network || "unknown"}, but this app requires{" "}
            {NETWORK_PASSPHRASE}. Please switch network in Freighter.
          </span>
        </div>
      )}
      {children}
    </WalletContext.Provider>
  );
}

export const useWallet = () => useContext(WalletContext);
