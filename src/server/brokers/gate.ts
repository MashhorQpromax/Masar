import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BROKER_LOGIN } from "@/domain/brokers";
import { BROKER_COOKIE, clearCookie, setCookie } from "../auth/request";
import type { Issued } from "../auth/sessions";
import { dataMode, getDb } from "../db/client";
import { demoBroker, readBrokerSession } from "./access";
import type { BrokerSelf } from "./portal";

/**
 * The broker signed in on this request, read once however many parts of the page ask. Null when
 * nobody is. A build without a database has no accounts: there, and only there, its first made-up
 * broker is who is there.
 */
export const currentBroker = cache(async (): Promise<BrokerSelf | null> => {
  const db = await getDb();
  if (dataMode() === "demo") return demoBroker(db);
  const token = (await cookies()).get(BROKER_COOKIE)?.value;
  return token ? readBrokerSession(db, token, new Date()) : null;
});

/**
 * The keeper of a broker's side. Every page and every action there calls this first, the way the
 * office's call `requireActor`. It fails closed: with no session, or the session of a broker who
 * was stopped a moment ago, the visitor goes to the brokers' sign-in and nothing of anyone's is read.
 */
export async function requireBroker(): Promise<BrokerSelf> {
  const broker = await currentBroker();
  if (!broker) redirect(BROKER_LOGIN);
  return broker;
}

/** Hands the browser the session a sign-in opened. Script on the page can never read it. */
export async function keepBrokerSession(session: Issued): Promise<void> {
  setCookie(await cookies(), BROKER_COOKIE, session.token, session.expiresAt);
}

/** The session cookie as sent, for the services that end it or keep it while ending the others. */
export async function brokerSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(BROKER_COOKIE)?.value;
}

export async function dropBrokerSession(): Promise<void> {
  clearCookie(await cookies(), BROKER_COOKIE);
}
