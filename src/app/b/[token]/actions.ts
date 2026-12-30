"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { latinDigits } from "@/copy/format";
import { BROKER_TOKEN, brokerPath } from "@/domain/brokers";
import { FILE_MAX_BYTES } from "@/domain/documents";
import { isFollowKind } from "@/domain/follow";
import { rowId } from "@/domain/shared/ids";
import { requestOrigin } from "@/server/auth/request";
import { brokerFile, brokerSay, brokerSubmit, openBroker, type BrokerSelf } from "@/server/brokers/portal";
import { dataMode, getDb, type Db } from "@/server/db/client";
import { DomainError } from "@/server/shared/errors";

/** What a form of a broker's page is told after it was sent. */
export interface BrokerAnswer {
  done?: boolean;
  error?: string;
}

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

/**
 * Runs one thing a broker sends. Nobody is signed in here: the link in the address is the key, and it
 * is looked up again on every send, so a link that was stopped a moment ago sends nothing. The
 * services then keep the broker to their own requests.
 */
async function fromLink(token: string, run: (db: Db, broker: BrokerSelf, ip: string | null) => Promise<void>): Promise<BrokerAnswer> {
  if (typeof token !== "string" || !BROKER_TOKEN.test(token)) return { error: "LINK_CLOSED" };
  const db = await getDb();
  const broker = await openBroker(db, { token });
  if (!broker) return { error: "LINK_CLOSED" };
  const { ip } = await requestOrigin();
  try {
    await run(db, broker, ip);
    return { done: true };
  } catch (error) {
    if (error instanceof DomainError) return { error: error.code };
    throw error;
  }
}

/** A request's number as a form hands it back. */
const idOf = (value: unknown): number | null => (typeof value === "number" ? rowId(value) : null);

/** An amount as typed: digits in either script, with or without separators. Null when nothing was typed. */
function amountOf(text: string): number | null {
  const digits = latinDigits(text).replace(/[^0-9]/g, "");
  return digits ? Number(digits) : null;
}

/** A request the broker sends in. It opens on its own page, where papers can follow it. */
export async function submitRequest(token: string, _before: BrokerAnswer, form: FormData): Promise<BrokerAnswer> {
  const kind = field(form, "kind");
  const opened: { id: number | null } = { id: null };
  const answer = await fromLink(token, async (db, broker, ip) => {
    const { clientId } = await brokerSubmit(db, {
      broker,
      input: { name: field(form, "name"), phone: field(form, "phone"), city: field(form, "city"), kind: isFollowKind(kind) ? kind : null, amount: amountOf(field(form, "amount")), said: field(form, "said") },
      ip,
    });
    opened.id = clientId;
    revalidatePath(brokerPath(token));
  });
  if (answer.done && opened.id != null) redirect(`${brokerPath(token)}/r/${opened.id}?saved=new`);
  return answer;
}

/** A word from the broker to the office on one of their requests. */
export async function sayToOffice(token: string, clientId: number, _before: BrokerAnswer, form: FormData): Promise<BrokerAnswer> {
  const id = idOf(clientId);
  if (id == null) return { error: "NOT_FOUND" };
  return fromLink(token, async (db, broker, ip) => {
    await brokerSay(db, { broker, clientId: id, text: field(form, "said"), ip });
    revalidatePath(`${brokerPath(token)}/r/${id}`);
  });
}

/** Keeps one file the broker sends for one of their requests. */
export async function sendFile(token: string, clientId: number, formData: FormData): Promise<{ error?: string }> {
  // The demo holds invented requests and is open to anyone with its address. A real paper is never taken there.
  if (dataMode() === "demo") return { error: "DEMO" };
  const id = idOf(clientId);
  const file = formData.get("file");
  if (id == null) return { error: "NOT_FOUND" };
  if (!(file instanceof File) || file.size === 0) return { error: "NO_FILE" };
  if (file.size > FILE_MAX_BYTES) return { error: "FILE_TOO_LARGE" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const answer = await fromLink(token, async (db, broker, ip) => {
    await brokerFile(db, { broker, clientId: id, file: { name: file.name, bytes }, ip });
    revalidatePath(`${brokerPath(token)}/r/${id}`);
  });
  return answer.error ? { error: answer.error } : {};
}
