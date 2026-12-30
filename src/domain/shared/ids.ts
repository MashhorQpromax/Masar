/** The largest number a row of the database can carry. */
export const ROW_ID_MAX = 2_147_483_647;

/**
 * A row's number as an address or a form names it: a whole number a row can carry, written in plain
 * digits. Null for anything else, so what is not a number names nothing and is never looked up.
 */
export function rowId(value: unknown): number | null {
  const id = typeof value === "number" ? value : typeof value === "string" && /^[0-9]{1,10}$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(id) && id > 0 && id <= ROW_ID_MAX ? id : null;
}
