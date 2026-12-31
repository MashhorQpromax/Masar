"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { FOLLOW_EVENT } from "@/copy/follow";
import { latinDigits } from "@/copy/format";
import { can } from "@/domain/auth";
import { FILE_MAX_BYTES } from "@/domain/documents";
import { FOLLOW_EVENTS, isFollowKind, isFollowOpen, type FollowEvent } from "@/domain/follow";
import { rowId } from "@/domain/shared/ids";
import { followScope, requireInApp } from "@/server/auth/actor";
import { setRequestBroker } from "@/server/brokers/service";
import { getDb } from "@/server/db/client";
import { addFollowFile, assignRequest, closeFollow, logFollow, openRequest, reopenFollow, takeRequest } from "@/server/follow/service";
import { DomainError } from "@/server/shared/errors";

/** What a form of the app is told after it was sent. */
export interface FollowAnswer {
  done?: boolean;
  error?: string;
  params?: Record<string, string>;
}

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

async function attempt(run: () => Promise<void>): Promise<FollowAnswer> {
  try {
    await run();
    return { done: true };
  } catch (error) {
    if (error instanceof DomainError) return { error: error.code, params: error.params };
    throw error;
  }
}

function refresh(clientId?: number): void {
  revalidatePath("/app");
  if (clientId != null) {
    revalidatePath(`/app/${clientId}`);
    revalidatePath(`/clients/${clientId}`);
  }
}

/** An amount as typed: digits in either script, with or without separators. Null when nothing was typed. */
function amountOf(text: string): number | null {
  const digits = latinDigits(text).replace(/[^0-9]/g, "");
  return digits ? Number(digits) : null;
}

/** A number a form names a person or a broker by. Null: none was picked, or what came is not a number. */
const idOf = rowId;

/** Opens a file for a new request and goes back to the list, where it now stands. */
export async function addRequest(_before: FollowAnswer, form: FormData): Promise<FollowAnswer> {
  const actor = await requireInApp("follow.work");
  const kind = field(form, "kind");
  // Who a new request is given to is the manager's to say. From anyone else it stays with the person who wrote it.
  const owner = field(form, "owner");
  const ownerId = can(actor.role, "follow.assign") && owner ? (owner === "none" ? null : (idOf(owner) ?? undefined)) : undefined;
  const answer = await attempt(async () => {
    await openRequest(await getDb(), {
      input: {
        name: field(form, "name"),
        phone: field(form, "phone"),
        city: field(form, "city"),
        kind: isFollowKind(kind) ? kind : null,
        amount: amountOf(field(form, "amount")),
        source: field(form, "source"),
        said: field(form, "said"),
        nextStep: field(form, "nextStep"),
        due: field(form, "due"),
      },
      actor,
      brokerId: idOf(field(form, "broker")),
      ownerId,
    });
    refresh();
  });
  if (answer.done) redirect("/app?saved=new");
  return answer;
}

/** The number of a request as a form hands it back. What is not a file's number names no file. */
const fileOf = (clientId: unknown): number | null => (typeof clientId === "number" ? rowId(clientId) : null);
const NO_FILE: FollowAnswer = { error: "NOT_FOUND" };

/** Writes down a follow-up on a request, and goes back to the list for the next one. */
export async function saveFollow(file: number, _before: FollowAnswer, form: FormData): Promise<FollowAnswer> {
  const actor = await requireInApp("follow.work");
  const clientId = fileOf(file);
  if (clientId == null) return NO_FILE;
  const picked = field(form, "event");
  const event = (FOLLOW_EVENTS as readonly string[]).includes(picked) ? (picked as FollowEvent) : null;
  const state = field(form, "state");
  // A word for the broker with nothing else is an answer to them, and is said back as one.
  const told = !event && !field(form, "said").trim() && field(form, "toBroker").trim().length > 0;
  const answer = await attempt(async () => {
    await logFollow(await getDb(), {
      clientId,
      input: {
        event,
        eventSaid: event ? FOLLOW_EVENT[event].said : null,
        said: field(form, "said"),
        toBroker: field(form, "toBroker"),
        state: isFollowOpen(state) ? state : null,
        nextStep: field(form, "nextStep"),
        due: field(form, "due"),
      },
      actor,
      seen: followScope(actor),
    });
    refresh(clientId);
  });
  if (answer.done) redirect(told ? "/app?saved=told" : "/app?saved=follow");
  return answer;
}

/** Closes a request as done or as not successful, with the word that stays on its file. */
export async function endFollow(file: number, _before: FollowAnswer, form: FormData): Promise<FollowAnswer> {
  const actor = await requireInApp("follow.work");
  const clientId = fileOf(file);
  if (clientId == null) return NO_FILE;
  const outcome = field(form, "outcome") === "won" ? "won" : "lost";
  const answer = await attempt(async () => {
    await closeFollow(await getDb(), { clientId, outcome, reason: field(form, "reason"), toBroker: field(form, "toBroker"), actor, seen: followScope(actor) });
    refresh(clientId);
  });
  if (answer.done) redirect("/app?saved=closed");
  return answer;
}

export async function reopen(file: number): Promise<void> {
  const actor = await requireInApp("follow.work");
  const clientId = fileOf(file);
  if (clientId == null) return;
  await reopenFollow(await getDb(), { clientId, actor, seen: followScope(actor) });
  refresh(clientId);
}

/** Takes a request nobody has taken yet. */
export async function take(file: number, _before: FollowAnswer): Promise<FollowAnswer> {
  const actor = await requireInApp("follow.work");
  const clientId = fileOf(file);
  if (clientId == null) return NO_FILE;
  const answer = await attempt(async () => {
    await takeRequest(await getDb(), { clientId, actor, seen: followScope(actor) });
    refresh(clientId);
  });
  // The row that offered it goes, and nothing else on the page changes: the page says it was taken.
  if (answer.done) redirect(`/app/${clientId}?saved=taken`);
  return answer;
}

/** Gives a request to a person of the office, or to nobody. */
export async function assign(file: number, owner: string): Promise<FollowAnswer> {
  const actor = await requireInApp("follow.assign");
  const clientId = fileOf(file);
  if (clientId == null) return NO_FILE;
  const ownerId = owner === "none" ? null : idOf(owner);
  if (owner !== "none" && ownerId == null) return { error: "ASSIGN_REFUSED" };
  return attempt(async () => {
    await assignRequest(await getDb(), { clientId, ownerId, actor });
    refresh(clientId);
  });
}

/** Says which broker follows a request through their link, or that none does. */
export async function tieBroker(file: number, broker: string): Promise<FollowAnswer> {
  const actor = await requireInApp("broker.manage");
  const clientId = fileOf(file);
  if (clientId == null) return NO_FILE;
  const brokerId = broker === "none" ? null : idOf(broker);
  if (broker !== "none" && brokerId == null) return { error: "NOT_FOUND" };
  return attempt(async () => {
    await setRequestBroker(await getDb(), { clientId, brokerId, actor });
    refresh(clientId);
    revalidatePath("/app/brokers");
  });
}

/** Keeps one file a person of the office adds to a request. */
export async function attach(file: number, formData: FormData): Promise<{ error?: string }> {
  const actor = await requireInApp("follow.work");
  // The demo holds invented requests and is open to anyone with its address. A real paper is never taken there.
  if (actor.demo) return { error: "DEMO" };
  const clientId = fileOf(file);
  if (clientId == null) return NO_FILE;
  const sent = formData.get("file");
  if (!(sent instanceof File) || sent.size === 0) return { error: "NO_FILE" };
  if (sent.size > FILE_MAX_BYTES) return { error: "FILE_TOO_LARGE" };
  const bytes = new Uint8Array(await sent.arrayBuffer());
  const answer = await attempt(async () => {
    await addFollowFile(await getDb(), { clientId, file: { name: sent.name, bytes }, actor, seen: followScope(actor) });
    refresh(clientId);
  });
  return answer.error ? { error: answer.error } : {};
}
