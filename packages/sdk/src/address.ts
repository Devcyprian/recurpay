import { StrKey } from "@stellar/stellar-sdk";

export const isWalletAddress = (value: string): boolean =>
  StrKey.isValidEd25519PublicKey(value) || StrKey.isValidContract(value);
