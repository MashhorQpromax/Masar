/**
 * The roles of the office, from the widest reach to the narrowest. The last one, the clerk, is kept
 * to the follow-up app: the requests in their own hands, and the ones nobody has taken yet.
 */
export const ROLES = ["admin", "analyst", "officer", "viewer", "clerk"] as const;
export type Role = (typeof ROLES)[number];

/** The parts of the system a person walks into: the whole office, or the follow-up app made for a phone. */
export const AREAS = ["office", "follow"] as const;
export type Area = (typeof AREAS)[number];

/** A role kept to some parts. A role that is not named here goes everywhere. */
const KEPT_TO: Partial<Record<Role, readonly Area[]>> = { clerk: ["follow"] };

/** Whether a role may walk into a part of the system at all, before any permission is asked. */
export function mayEnter(role: Role, area: Area): boolean {
  const kept = KEPT_TO[role];
  return !kept || kept.includes(area);
}

/** Where a person starts, and where they are sent back to from a door that is not theirs. */
export const homeOf = (role: Role): string => (mayEnter(role, "office") ? "/" : "/app");

/**
 * Whether a role sees only its own requests in the follow-up app, with the ones nobody has taken.
 * It is the role kept to that app: everyone else there sees every request, as they do in the office.
 */
export const ownRequestsOnly = (role: Role): boolean => !mayEnter(role, "office");

/**
 * What each role may do. Everyone who is signed in may read what is in the parts they may enter; a
 * permission is asked only where something changes or something private is shown. A viewer holds
 * none of them, and a clerk holds only the work of the follow-up app.
 */
const PERMISSIONS = {
  "client.create": ["admin", "analyst", "officer"],
  "client.edit": ["admin", "analyst", "officer"],
  "client.delete": ["admin"],
  "client.view_pii": ["admin", "analyst", "officer"],
  "deal.edit": ["admin", "analyst", "officer"],
  /** Setting a deal's fee away from what it had, with the reason. Whoever may change a deal sees its fee; this changes it. */
  "fee.set": ["admin", "analyst"],
  /** Approving a deal's fee plan: the office's fee and what the client keeps, signed. The manager's alone until the owner says otherwise. */
  "fee.approve": ["admin"],
  /** Approving a client's analysis: the office's recommendation, signed. Until the owner says otherwise, the manager's alone. */
  "study.approve": ["admin"],
  "doc.upload": ["admin", "analyst", "officer"],
  "doc.verify": ["admin", "analyst"],
  "app.manage": ["admin", "analyst", "officer"],
  "lender.manage": ["admin", "analyst"],
  /** Saying that a lender's term was checked against its source. The result of every study rests on it. */
  "lender.confirm": ["admin"],
  /** Approving a request to a lender before anyone sends it: what the lender will be told about a client, signed. The manager's alone until the owner says otherwise. */
  "request.approve": ["admin"],
  "user.manage": ["admin"],
  /** The office's own settings: the fee policy every new deal starts from. */
  "settings.manage": ["admin"],
  "audit.view": ["admin"],
  /** Working requests in the follow-up app: adding one, writing a follow-up, closing it, and seeing the number to call. */
  "follow.work": ["admin", "analyst", "officer", "clerk"],
  /** Giving a request to a person of the office, or taking it from one. The manager's alone until the owner says otherwise. */
  "follow.assign": ["admin"],
  /** The brokers: who they are, the link each one enters by, and which requests are theirs. */
  "broker.manage": ["admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export const PERMISSION_NAMES = Object.keys(PERMISSIONS) as Permission[];

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Why a sign-in was refused. One answer covers a wrong password, an unknown email and a stopped account. */
export type SignInRefusal = "BAD_CREDENTIALS" | "BAD_CODE" | "BAD_PASSKEY" | "LOCKED" | "TOO_MANY" | "STEP_EXPIRED";

/** New passwords: at least this many characters. Passwords set before the rebuild keep working. */
export const PASSWORD_MIN = 10;
/** bcrypt reads the first 72 bytes only. A longer password is refused instead of silently cut. */
export const PASSWORD_MAX_BYTES = 72;

export type PasswordProblem = "PASSWORD_SHORT" | "PASSWORD_LONG";

export function passwordProblem(password: string): PasswordProblem | null {
  if ([...password].length < PASSWORD_MIN) return "PASSWORD_SHORT";
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return "PASSWORD_LONG";
  return null;
}
