"use client";

import useSWR from "swr";
import { client, tokenInfo } from "./config";

/** What a wallet holds of a token, or why it cannot hold it yet. */
export function useHolding(address: string | null | undefined, token: string | undefined) {
  return useSWR(address && token ? ["holding", address, token] : null, () =>
    client.getHolding(address!, tokenInfo(token!) ?? { code: "", contractId: token! }),
  );
}
