"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { FOLLOW_EVENT } from "@/copy/follow";
import { latinDigits } from "@/copy/format";
import { FOLLOW_EVENTS, isFollowKind, isFollowOpen, type FollowEvent } from "@/domain/follow";
import { requireActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { closeFollow, logFollow, openRequest, reopenFollow } from "@/server/follow/service";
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

/** Opens a file for a new request and goes back to the list, where it now stands. */
export async function addRequest(_before: FollowAnswer, form: FormData): Promise<FollowAnswer> {
  const actor = await requireActor("client.create");
  const kind = field(form, "kind");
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
    });
    refresh();
  });
  if (answer.done) redirect("/app?saved=new");
  return answer;
}

/** Writes down a follow-up on a request, and goes back to the list for the next one. */
export async function saveFollow(clientId: number, _before: FollowAnswer, form: FormData): Promise<FollowAnswer> {
  const actor = await requireActor("client.edit");
  const picked = field(form, "event");
  const event = (FOLLOW_EVENTS as readonly string[]).includes(picked) ? (picked as FollowEvent) : null;
  const state = field(form, "state");
  const answer = await attempt(async () => {
    await logFollow(await getDb(), {
      clientId,
      input: {
        event,
        eventSaid: event ? FOLLOW_EVENT[event].said : null,
        said: field(form, "said"),
        state: isFollowOpen(state) ? state : null,
        nextStep: field(form, "nextStep"),
        due: field(form, "due"),
      },
      actor,
    });
    refresh(clientId);
  });
  if (answer.done) redirect("/app?saved=follow");
  return answer;
}

/** Closes a request as done or as not successful, with the word that stays on its file. */
export async function endFollow(clientId: number, _before: FollowAnswer, form: FormData): Promise<FollowAnswer> {
  const actor = await requireActor("client.edit");
  const outcome = field(form, "outcome") === "won" ? "won" : "lost";
  const answer = await attempt(async () => {
    await closeFollow(await getDb(), { clientId, outcome, reason: field(form, "reason"), actor });
    refresh(clientId);
  });
  if (answer.done) redirect("/app?saved=closed");
  return answer;
}

export async function reopen(clientId: number): Promise<void> {
  const actor = await requireActor("client.edit");
  await reopenFollow(await getDb(), { clientId, actor });
  refresh(clientId);
}
