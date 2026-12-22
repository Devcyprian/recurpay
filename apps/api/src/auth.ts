import { createHash, randomBytes } from "node:crypto";
import { StrKey, WebAuth, type Keypair, type rpc } from "@stellar/stellar-sdk";
import type { Db } from "./db.js";

const CHALLENGE_SECS = 300;
export const SESSION_SECS = 7 * 24 * 3600;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export interface AuthOptions {
  server: Keypair;
  homeDomain: string;
  networkPassphrase: string;
  accounts: Pick<rpc.Server, "getAccountEntry">;
}

/** SEP-10 style: a transaction that can never be submitted, for the wallet to sign. */
export const buildChallenge = (o: AuthOptions, address: string): string =>
  WebAuth.buildChallengeTx(o.server, address, o.homeDomain, CHALLENGE_SECS, o.networkPassphrase, o.homeDomain);

export class SignInError extends Error {}

/** Check a signed challenge and open a session. Each challenge works once. */
export async function openSession(db: Db, o: AuthOptions, signedXdr: string): Promise<{ token: string; address: string }> {
  let address: string;
  try {
    const server = o.server.publicKey();
    address = WebAuth.readChallengeTx(signedXdr, server, o.networkPassphrase, o.homeDomain, o.homeDomain).clientAccountID;
    const { signers, threshold } = await accountSigners(o, address);
    WebAuth.verifyChallengeTxThreshold(
      signedXdr,
      server,
      o.networkPassphrase,
      threshold,
      signers,
      o.homeDomain,
      o.homeDomain,
    );
  } catch (error) {
    throw new SignInError(`Sign-in was refused: ${(error as Error).message}`);
  }
  const token = randomBytes(32).toString("base64url");
  const { rowCount } = await db.query(
    `INSERT INTO sessions (token_hash, address, challenge_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4)) ON CONFLICT (challenge_hash) DO NOTHING`,
    [sha256(token), address, challengeId(o, signedXdr), SESSION_SECS],
  );
  if (!rowCount) throw new SignInError("This sign-in request was already used");
  return { token, address };
}

/** The transaction hash, which stays the same however the envelope is encoded or signed. */
function challengeId(o: AuthOptions, signedXdr: string): string {
  const { tx } = WebAuth.readChallengeTx(signedXdr, o.server.publicKey(), o.networkPassphrase, o.homeDomain, o.homeDomain);
  return Buffer.from(tx.hash()).toString("hex");
}

/** Who may sign for this account, and the weight needed. A new account signs with its own key. */
async function accountSigners(o: AuthOptions, address: string) {
  const own = (weight: number) => ({ key: address, weight, type: "ed25519_public_key" });
  const account = await o.accounts.getAccountEntry(address).catch((e: unknown) => {
    if (/not found/i.test(String(e))) return null;
    throw e;
  });
  if (!account) return { signers: [own(1)], threshold: 1 };
  const [master = 1, , medium = 0] = account.thresholds.toBytes();
  const signers = account.signers.flatMap((s) =>
    s.key.type === "signerKeyTypeEd25519"
      ? [{ key: StrKey.encodeEd25519PublicKey(s.key.ed25519.toBytes() as Buffer), weight: s.weight, type: "ed25519_public_key" }]
      : [],
  );
  return { signers: [own(master), ...signers].filter((s) => s.weight > 0), threshold: Math.max(1, medium) };
}

export async function sessionAddress(db: Db, token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const { rows } = await db.query<{ address: string }>(
    "SELECT address FROM sessions WHERE token_hash = $1 AND expires_at > now()",
    [sha256(token)],
  );
  return rows[0]?.address ?? null;
}

export const closeSession = (db: Db, token: string) =>
  db.query("DELETE FROM sessions WHERE token_hash = $1 OR expires_at < now()", [sha256(token)]);
