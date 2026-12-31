import { boolean, index, integer, text } from "drizzle-orm/pg-core";
import { at, createdAt, id, masar } from "./_shared";
import { users } from "./identity";

/**
 * A broker: someone outside the office who brings requests and follows them from an account of
 * their own. A broker is not a user of the office: they sign in at their own door with their mobile
 * and a password, hold no role, and reach nothing but their own requests.
 */
export const brokers = masar.table("brokers", {
  id: id(),
  name: text().notNull(),
  /** The mobile they sign in with, and the one the office sends their invitation to. One broker to a number. */
  phone: text().notNull().unique(),
  /** A stopped broker signs in to nothing. Their requests stay with the office. */
  active: boolean().notNull().default(true),
  /** bcrypt. Null until the broker has chosen a password from an invitation; nobody of the office ever types one. */
  passwordHash: text(),
  /**
   * The invitation a broker chooses their password from, once. Its token is derived from this seed
   * and the application secret, so the office can show an invitation that still waits again, and a
   * copy of the database alone opens none. Null, with the two below, when no invitation waits.
   */
  inviteSeed: text(),
  /** SHA-256 of the invitation's token. The token itself is only ever in the invitation. */
  inviteHash: text().unique(),
  inviteExpiresAt: at(),
  failedLogins: integer().notNull().default(0),
  lockedUntil: at(),
  lastLoginAt: at(),
  /** When they last opened their list. */
  lastSeenAt: at(),
  createdBy: integer().references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: createdAt(),
});

/**
 * Where a broker is signed in. Kept apart from the office's sessions, so a cookie of one side can
 * never be read as a way in to the other.
 */
export const brokerSessions = masar.table(
  "broker_sessions",
  {
    /** SHA-256 of the cookie token. The token itself is never stored. */
    tokenHash: text().primaryKey(),
    brokerId: integer()
      .notNull()
      .references(() => brokers.id, { onDelete: "cascade" }),
    expiresAt: at().notNull(),
    ip: text(),
    userAgent: text(),
    createdAt: createdAt(),
  },
  (t) => [index("broker_sessions_broker_idx").on(t.brokerId), index("broker_sessions_expires_idx").on(t.expiresAt)],
);
