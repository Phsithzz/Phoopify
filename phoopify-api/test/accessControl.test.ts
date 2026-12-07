import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db", () => import("./helpers"));
vi.mock("@clerk/express", () => ({ getAuth: vi.fn() }));
vi.mock("../src/lib/polar", () => ({ polarCreateCheckout: vi.fn() }));

import { getAuth } from "@clerk/express";
import { addPaidOrder, addProduct, addUser, call, resetDatabase } from "./helpers";
import { getOrder } from "../src/controllers/orderController";
import { requireAdmin } from "../src/controllers/adminController";
import { createCheckout } from "../src/controllers/checkoutController";
import { polarCreateCheckout } from "../src/lib/polar";

function signIn(clerkUserId: string | null) {
  vi.mocked(getAuth).mockReturnValue(
    (clerkUserId ? { userId: clerkUserId, isAuthenticated: true } : { userId: null, isAuthenticated: false }) as never,
  );
}

describe("who can open an order", () => {
  beforeEach(resetDatabase);

  it("the buyer can", async () => {
    const buyer = await addUser("user_buyer");
    const order = await addPaidOrder(buyer.id);
    signIn("user_buyer");
    const result = await call(getOrder, { params: { id: order.id } });
    expect(result.status).toBe(200);
  });

  it("another customer gets 404, so they cannot even tell it exists", async () => {
    const buyer = await addUser("user_buyer");
    await addUser("user_other");
    const order = await addPaidOrder(buyer.id);
    signIn("user_other");
    const result = await call(getOrder, { params: { id: order.id } });
    expect(result.status).toBe(404);
  });

  it("support staff can, to help with the order", async () => {
    const buyer = await addUser("user_buyer");
    await addUser("user_support", "support");
    const order = await addPaidOrder(buyer.id);
    signIn("user_support");
    const result = await call(getOrder, { params: { id: order.id } });
    expect(result.status).toBe(200);
  });

  it("a malformed order id is 404, not a server error", async () => {
    await addUser("user_buyer");
    signIn("user_buyer");
    const result = await call(getOrder, { params: { id: "not-a-uuid" } });
    expect(result.status).toBe(404);
  });

  it("signed-out visitors get 401", async () => {
    signIn(null);
    const result = await call(getOrder, { params: { id: "00000000-0000-4000-8000-000000000000" } });
    expect(result.status).toBe(401);
  });
});

describe("admin area", () => {
  beforeEach(resetDatabase);

  it("lets an admin through", async () => {
    await addUser("user_admin", "admin");
    signIn("user_admin");
    const result = await call(requireAdmin);
    expect(result.nextCalled).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it("refuses customers", async () => {
    await addUser("user_buyer");
    signIn("user_buyer");
    const result = await call(requireAdmin);
    expect(result.status).toBe(403);
  });

  it("refuses a signed-in account that has not synced from Clerk yet, without crashing", async () => {
    signIn("user_not_synced_yet");
    const result = await call(requireAdmin);
    expect(result.status).toBe(403);
    expect(result.error).toBeUndefined();
  });
});

describe("checkout", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.mocked(polarCreateCheckout).mockReset();
    vi.mocked(polarCreateCheckout).mockResolvedValue({ id: "chk_1", url: "https://polar.test/checkout/chk_1" } as never);
  });

  it("prices the cart from the database, not from the browser", async () => {
    await addUser("user_buyer");
    const mug = await addProduct("mug", 25000);
    signIn("user_buyer");

    const result = await call(createCheckout, {
      body: { items: [{ productId: mug.id, quantity: 2, unitPriceCents: 1 }] },
    });

    expect(result.status).toBe(200);
    const body = vi.mocked(polarCreateCheckout).mock.calls[0][1];
    expect(Object.values(body.prices!)[0][0].price_amount).toBe(50000);
  });

  it("refuses a total under the ฿20 minimum before calling Polar", async () => {
    await addUser("user_buyer");
    const sticker = await addProduct("sticker", 1500);
    signIn("user_buyer");

    const result = await call(createCheckout, { body: { items: [{ productId: sticker.id, quantity: 1 }] } });

    expect(result.status).toBe(400);
    expect(JSON.stringify(result.body)).toContain("20");
    expect(polarCreateCheckout).not.toHaveBeenCalled();
  });
});
