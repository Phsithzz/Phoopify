import { z } from "zod";

const uuid = z.string().uuid();

/** Route ids are UUIDs; anything else would make Postgres throw and surface as a 500. */
export function isUuid(value: unknown): value is string {
  return uuid.safeParse(value).success;
}
