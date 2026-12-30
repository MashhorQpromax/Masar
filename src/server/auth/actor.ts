import "server-only";
import { redirect } from "next/navigation";
import { can, homeOf, mayEnter, ownRequestsOnly, type Area, type Permission, type Role } from "@/domain/auth";
import { dataMode } from "../db/client";
import type { Actor } from "../shared/actor";
import { currentSession, requestOrigin } from "./request";

/** The person using the app in this request. */
export interface CurrentUser extends Actor {
  name: string;
  role: Role;
  /** No one signed in: the build runs on fictional data only. */
  demo: boolean;
}

const DEMO: CurrentUser = { userId: null, name: "عرض تجريبي", role: "admin", demo: true };

/**
 * Who is using the app. Every page and every action calls this first, and names the permission it needs
 * when it changes something or shows something private.
 *
 * It fails closed. Without a session the visitor goes to the sign-in screen; without the permission, to a
 * page that says so. Real data is never read before this returns. A build with no database has no accounts
 * and no real data: there, and only there, the visitor is let in as a demo.
 *
 * A door is in the office unless it says otherwise. A role kept to the follow-up app is turned back
 * from every door of the office before any permission is looked at, so a page or an action written
 * tomorrow is closed to it without anyone remembering to close it.
 */
export async function requireActor(permission?: Permission, area: Area = "office"): Promise<CurrentUser> {
  if (dataMode() === "demo") return DEMO;
  const session = await currentSession();
  if (!session) redirect("/login");
  const { role } = session.user;
  if (!mayEnter(role, area)) redirect(homeOf(role));
  if (permission && !can(role, permission)) redirect(mayEnter(role, "office") ? "/denied" : homeOf(role));
  const { ip } = await requestOrigin();
  return { userId: session.user.id, name: session.user.name, role, ip, demo: false };
}

/** The door of the follow-up app, which a person kept to that app may also walk through. */
export const requireInApp = (permission?: Permission): Promise<CurrentUser> => requireActor(permission, "follow");

/** The files a person sees in the follow-up app: everyone's, or only their own and the ones nobody took. */
export const followScope = (me: CurrentUser): { only?: number } => (ownRequestsOnly(me.role) && me.userId != null ? { only: me.userId } : {});
