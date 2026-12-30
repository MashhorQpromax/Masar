import "server-only";
import { cache } from "react";
import { getDb } from "../db/client";
import { openBroker, type BrokerSelf } from "./portal";

/**
 * The broker a link opens, read once for a request however many parts of the page ask. Null: the
 * link is shut, and nothing of anyone's is read. Every page and every action of a broker's side
 * starts here, the way the office's start at `requireActor`.
 */
export const brokerOf = cache(async (token: string): Promise<BrokerSelf | null> => openBroker(await getDb(), { token }));
