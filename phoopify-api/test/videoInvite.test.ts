import { beforeEach, describe, expect, it, vi } from "vitest";

// A stand-in for Stream that behaves like the real API where it matters here:
// adding the same user twice in one call is rejected ("present in conflicting operations").
const stream = vi.hoisted(() => {
  const channel = {
    create: vi.fn(async () => ({})),
    addMembers: vi.fn(async (ids: string[]) => {
      if (new Set(ids).size !== ids.length) {
        throw new Error("user is present in conflicting operations (in add_members and add_members)");
      }
      return {};
    }),
    sendMessage: vi.fn(async () => ({})),
  };
  return { channel, server: { upsertUser: vi.fn(async () => ({})), channel: vi.fn(() => channel) } };
});

vi.mock("../src/db", () => import("./helpers"));
vi.mock("@clerk/express", () => ({ getAuth: vi.fn() }));
vi.mock("../src/lib/stream", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/stream")>()),
  getStreamChatServer: () => stream.server,
}));

import { getAuth } from "@clerk/express";
import { addPaidOrder, addUser, call, resetDatabase } from "./helpers";
import { createVideoInvite } from "../src/controllers/orderController";

function signIn(clerkUserId: string) {
  vi.mocked(getAuth).mockReturnValue({ userId: clerkUserId, isAuthenticated: true } as never);
}

describe("video call invite", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.clearAllMocks();
  });

  it("support invites the buyer: both join the order channel", async () => {
    const buyer = await addUser("user_buyer");
    await addUser("user_support", "support");
    const order = await addPaidOrder(buyer.id);
    signIn("user_support");

    const result = await call(createVideoInvite, { params: { id: order.id } });

    expect(result.status).toBe(200);
    expect(stream.channel.addMembers).toHaveBeenCalledWith(["clerk_user_buyer", "clerk_user_support"]);
  });

  it("an admin can invite on an order they bought themselves", async () => {
    // A one-account demo: the admin buys something, then opens the support chat for it.
    const admin = await addUser("user_admin", "admin");
    const order = await addPaidOrder(admin.id);
    signIn("user_admin");

    const result = await call(createVideoInvite, { params: { id: order.id } });

    expect(result.status).toBe(200);
    expect(result.nextCalled).toBe(false);
    expect(stream.channel.addMembers).toHaveBeenCalledWith(["clerk_user_admin"]);
  });

  it("a customer cannot send an invite", async () => {
    const buyer = await addUser("user_buyer");
    const order = await addPaidOrder(buyer.id);
    signIn("user_buyer");

    const result = await call(createVideoInvite, { params: { id: order.id } });

    expect(result.status).toBe(403);
    expect(stream.channel.addMembers).not.toHaveBeenCalled();
  });
});
