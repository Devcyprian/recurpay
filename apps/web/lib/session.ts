"use client";

import { useSWRConfig } from "swr";
import { api, useApi } from "./api";
import { useWallet } from "./wallet";

/** Whether the connected wallet has proved it is ours to show private data to. */
export function useSession() {
  const { address, sign } = useWallet();
  const { data, isLoading, error } = useApi<{ address: string }>(address ? "/v1/auth/session" : null, 0);
  const { mutate } = useSWRConfig();

  const signIn = async () => {
    if (!address) throw new Error("Connect a wallet first.");
    const challenge = await api<{ transaction: string; network_passphrase: string }>(
      `/v1/auth/challenge?address=${encodeURIComponent(address)}`,
    );
    const transaction = await sign(challenge.transaction, {
      networkPassphrase: challenge.network_passphrase,
      address,
    });
    await api("/v1/auth/session", { method: "POST", body: { transaction } });
    await mutate(() => true);
  };

  return {
    signedIn: Boolean(address) && !error && data?.address === address,
    isLoading: address === undefined || isLoading,
    /** The API itself is failing, as opposed to "not signed in". */
    unavailable: error && error.status !== 401 ? error : undefined,
    signIn,
  };
}
