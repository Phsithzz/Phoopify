import { beforeEach, describe, expect, it, vi } from "vitest";
import { Webhook } from "standardwebhooks";
import { eq } from "drizzle-orm";

vi.mock("../src/db", () => import("./helpers"));

import { addProduct, addUser, call, db, resetDatabase } from "./helpers";
import { checkoutSessions, orderItems, orders } from "../src/db/schema";
import { polarWebhookHandler } from "../src/webhooks/polar";

const SECRET = process.env.POLAR_WEBHOOK_SECRET!;

/** A Polar delivery signed the way Polar signs it (Standard Webhooks). */
function delivery(event: unknown, { id = "msg_1", secret = SECRET } = {}) {
  const payload = JSON.stringify(event);
  const timestamp = new Date();
  const signature = new Webhook(secret).sign(id, timestamp, payload);
  return {
    body: Buffer.from(payload),
    headers: {
      "webhook-id": id,
      "webhook-timestamp": String(Math.floor(timestamp.getTime() / 1000)),
      "webhook-signature": signature,
    },
  };
}

async function pendingCheckout() {
  const buyer = await addUser("user_buyer");
  const mug = await addProduct("mug", 25000);
  const [session] = await db
    .insert(checkoutSessions)
    .values({
      userId: buyer.id,
      lines: [{ productId: mug.id, quantity: 2, unitPriceCents: 25000 }],
      totalCents: 50000,
      currency: "thb",
      polarCheckoutId: "chk_1",
    })
    .returning();
  return { buyer, session };
}

function orderPaid(sessionId: string) {
  return {
    type: "order.paid",
    data: { id: "polar_order_1", checkout_id: "chk_1", metadata: { checkout_session_id: sessionId } },
  };
}

describe("Polar order.paid webhook", () => {
  beforeEach(resetDatabase);

  it("rejects a delivery whose signature does not match", async () => {
    const { session } = await pendingCheckout();
    const forged = delivery(orderPaid(session.id), { secret: "whsec_" + Buffer.from("not-the-real-secret").toString("base64") });

    const result = await call(polarWebhookHandler, forged);

    expect(result.status).toBe(400);
    expect(await db.select().from(orders)).toHaveLength(0);
  });

  it("turns the checkout session into one paid order with its items", async () => {
    const { buyer, session } = await pendingCheckout();

    const result = await call(polarWebhookHandler, delivery(orderPaid(session.id)));

    expect(result.status).toBe(200);
    const [order] = await db.select().from(orders);
    expect(order).toMatchObject({ userId: buyer.id, status: "paid", totalCents: 50000, polarOrderId: "polar_order_1" });
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ quantity: 2, unitPriceCents: 25000 });
    expect(await db.select().from(checkoutSessions)).toHaveLength(0);
  });

  it("does not create a second order when Polar retries the same event", async () => {
    const { session } = await pendingCheckout();
    const event = orderPaid(session.id);

    await call(polarWebhookHandler, delivery(event, { id: "msg_1" }));
    const retry = await call(polarWebhookHandler, delivery(event, { id: "msg_2" }));

    expect(retry.status).toBe(200);
    expect(retry.body).toMatchObject({ duplicate: true });
    expect(await db.select().from(orders)).toHaveLength(1);
  });

  it("acknowledges events it does not handle without touching orders", async () => {
    const result = await call(polarWebhookHandler, delivery({ type: "checkout.updated", data: {} }));
    expect(result.status).toBe(200);
    expect(await db.select().from(orders)).toHaveLength(0);
  });
});
