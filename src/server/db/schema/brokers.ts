import { boolean, integer, text } from "drizzle-orm/pg-core";
import { at, createdAt, id, masar } from "./_shared";
import { users } from "./identity";

/**
 * A broker: someone outside the office who brings requests and follows them through a link of their
 * own. A broker is not a user: they have no account and no role, and reach nothing but their page.
 */
export const brokers = masar.table("brokers", {
  id: id(),
  name: text().notNull(),
  /** The mobile the office sends the link to. */
  phone: text(),
  /** A stopped broker's link opens nothing. Their requests stay with the office. */
  active: boolean().notNull().default(true),
  /**
   * What the link's token is derived from, together with the application secret. It lets the office
   * show the link again, and a copy of the database alone opens no link.
   */
  seed: text().notNull(),
  /** SHA-256 of the link token. The token itself is only ever in the link. */
  tokenHash: text().notNull().unique(),
  views: integer().notNull().default(0),
  lastViewAt: at(),
  createdBy: integer().references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: createdAt(),
});
