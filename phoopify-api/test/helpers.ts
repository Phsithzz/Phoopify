import { createRequire } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { NextFunction, Request, Response } from "express";
import * as schema from "../src/db/schema";

/** An in-memory Postgres with the app's schema. Tests mock "../src/db" with this module. */
export const client = new PGlite();
export const db = drizzle(client, { schema });

let tablesCreated = false;

export async function resetDatabase() {
  if (!tablesCreated) {
    // drizzle-kit/api is CommonJS that requires "fs" at runtime; load it with Node's own require.
    const { pushSchema } = createRequire(import.meta.url)("drizzle-kit/api") as typeof import("drizzle-kit/api");
    const { apply } = await pushSchema(schema, db as never);
    await apply();
    tablesCreated = true;
  }
  await client.exec("TRUNCATE order_items, orders, checkout_sessions, products, users CASCADE");
}

export async function addUser(clerkUserId: string, role: schema.UserRole = "customer") {
  const [user] = await db
    .insert(schema.users)
    .values({ clerkUserId, email: `${clerkUserId}@example.com`, role })
    .returning();
  return user;
}

export async function addProduct(slug: string, priceCents: number) {
  const [product] = await db.insert(schema.products).values({ slug, name: slug, priceCents }).returning();
  return product;
}

export async function addPaidOrder(userId: string, totalCents = 50000) {
  const [order] = await db.insert(schema.orders).values({ userId, status: "paid", totalCents }).returning();
  return order;
}

export type Result = { status: number; body: unknown; nextCalled: boolean; error?: unknown };

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;

/** Calls an Express handler with a fake request and resolves with what it sent. */
export function call(
  handler: Handler,
  req: { params?: Record<string, string>; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Result> {
  return new Promise((resolve) => {
    const result: Result = { status: 200, body: undefined, nextCalled: false };
    const res = {
      status(code: number) {
        result.status = code;
        return res;
      },
      json(body: unknown) {
        result.body = body;
        resolve(result);
        return res;
      },
      send(body: unknown) {
        result.body = body;
        resolve(result);
        return res;
      },
    };
    const next = (error?: unknown) => {
      result.nextCalled = true;
      if (error) {
        result.status = 500;
        result.error = error;
      }
      resolve(result);
    };
    void handler(
      { params: req.params ?? {}, body: req.body, headers: req.headers ?? {} } as unknown as Request,
      res as unknown as Response,
      next,
    );
  });
}
