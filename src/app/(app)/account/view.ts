import "server-only";
import { cookies } from "next/headers";
import { methodText, ROLE } from "@/copy/auth";
import { dayShort } from "@/copy/format";
import { can } from "@/domain/auth";
import { deviceName } from "@/domain/auth/device";
import { securityState } from "@/server/auth/account";
import type { CurrentUser } from "@/server/auth/actor";
import { currentSession, relyingParty, requestOrigin, SESSION_COOKIE } from "@/server/auth/request";
import { getDb } from "@/server/db/client";
import type { AccountView } from "./Account";

/**
 * A person's own account as their page shows it, already worded: who they are here, how they sign
 * in, and where they are signed in. The office and the follow-up app each show it on a page of
 * their own, so a person kept to the app reaches theirs without a door of the office.
 */
export async function accountView(me: CurrentUser): Promise<AccountView> {
  const session = me.demo ? null : await currentSession();
  const { userAgent } = await requestOrigin();
  const now = new Date();
  const office = {
    users: can(me.role, "user.manage"),
    audit: can(me.role, "audit.view"),
    fees: can(me.role, "settings.manage"),
    month: can(me.role, "audit.view"),
    brokers: can(me.role, "broker.manage"),
  };

  if (!session) {
    // A build without a database has no accounts. The page shows what one looks like, and changes nothing.
    return {
      demo: true,
      name: me.name,
      role: ROLE[me.role],
      email: null,
      entered: "",
      authenticator: false,
      codeStopped: false,
      passkeysOn: false,
      passkeys: [],
      devices: [{ name: deviceName(userAgent), since: dayShort(now), how: "", current: true }],
      office,
    };
  }
  const state = await securityState(await getDb(), { userId: session.user.id, sessionToken: (await cookies()).get(SESSION_COOKIE)?.value, now });
  return {
    demo: false,
    name: session.user.name,
    role: ROLE[session.user.role],
    email: session.user.email,
    entered: methodText(session.method),
    authenticator: state.authenticator,
    codeStopped: state.codeStopped,
    passkeysOn: (await relyingParty()) != null,
    passkeys: state.passkeys.map((key) => ({
      id: key.id,
      name: key.name ?? "جهاز",
      added: dayShort(key.createdAt),
      used: key.lastUsedAt ? dayShort(key.lastUsedAt) : null,
    })),
    devices: state.sessions.map((line) => ({
      name: deviceName(line.userAgent),
      since: dayShort(line.createdAt),
      how: methodText(line.method),
      current: line.current,
    })),
    office,
  };
}
