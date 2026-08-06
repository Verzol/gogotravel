/**
 * Suite E — roles and server-side enforcement (docs/05-Test-Plan.md §7).
 *
 * These deliberately bypass the browser. The point of the suite is that the UI
 * hiding a control proves nothing, so every check here is a raw call to
 * PostgREST or an RPC with a token that should not be allowed to make it.
 *
 * Read §7 before adding to this file: since migration 20260727190000, RLS only
 * answers "is this person a member of this trip?". Role rules live in the
 * server action, so a direct API call that succeeds where the UI would refuse
 * is usually TC-E17 (documented and accepted), not a finding.
 */
import { test, expect, type APIRequestContext } from "@playwright/test";

import {
  ANON_KEY,
  SUPABASE_URL,
  accessToken,
  anonHeaders,
  authHeaders,
  hasSupabase,
} from "../support/env";

/** Optional fixture ids — the rows suite E needs to aim at something real. */
const TRIP_ID = process.env.E2E_TRIP_ID ?? "";
const DAY_ID = process.env.E2E_DAY_ID ?? "";
const VIEWER_MEMBER_ROW = process.env.E2E_VIEWER_MEMBER_ROW_ID ?? "";

test.skip(!hasSupabase, "NEXT_PUBLIC_SUPABASE_URL / ANON_KEY are not set.");

type PostgrestError = { code?: string; message?: string };

async function rest(
  request: APIRequestContext,
  path: string,
  init: { method?: string; headers: Record<string, string>; data?: unknown } = {
    headers: {},
  },
) {
  return request.fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: init.headers,
    data: init.data as Record<string, unknown> | undefined,
  });
}

/**
 * Argument names must match the signatures in supabase/migrations exactly.
 * PostgREST resolves an RPC by argument name *before* it checks permissions, so
 * a wrong name yields PGRST202 ("function not found") and the test would pass
 * for entirely the wrong reason — it would prove the function is unreachable,
 * not that it is protected. The assertions below fail loudly on PGRST202.
 */
const RPC_ARGS: Record<string, Record<string, unknown>> = {
  create_trip: {
    p_name: "Anon trip",
    p_destination: "Nowhere",
    p_start_date: "2026-08-14",
    p_end_date: "2026-08-18",
    p_currency: "EUR",
  },
  update_trip: {
    p_trip_id: "00000000-0000-0000-0000-000000000000",
    p_name: "Anon trip",
    p_destination: "Nowhere",
    p_start_date: "2026-08-14",
    p_end_date: "2026-08-18",
    p_currency: "EUR",
  },
  trip_days_at_risk: {
    p_trip_id: "00000000-0000-0000-0000-000000000000",
    p_start_date: "2026-08-14",
    p_end_date: "2026-08-18",
  },
  move_activity: {
    p_activity_id: "00000000-0000-0000-0000-000000000000",
    p_to_day_id: "00000000-0000-0000-0000-000000000000",
    p_to_index: 0,
  },
  preview_invite: { p_token: "00000000-0000-0000-0000-000000000000" },
  join_trip_by_invite: { p_token: "00000000-0000-0000-0000-000000000000" },
  // Reshaped by 20260805090000: the amount and the payer are both optional now
  // (that combination is a draft), and p_paid_from names which side paid.
  create_expense: {
    p_trip_id: "00000000-0000-0000-0000-000000000000",
    p_description: "Anon expense",
    p_currency: "EUR",
    p_split_type: "equal",
    p_paid_from: "member",
    p_shares: [],
    p_amount_cents: 1000,
    p_payer_id: "00000000-0000-0000-0000-000000000000",
  },
  update_expense: {
    p_expense_id: "00000000-0000-0000-0000-000000000000",
    p_description: "Anon expense",
    p_split_type: "equal",
    p_paid_from: "member",
    p_shares: [],
    p_amount_cents: 1000,
    p_payer_id: "00000000-0000-0000-0000-000000000000",
  },
};

function assertNotSignatureDrift(rpc: string, body: PostgrestError): void {
  expect(
    body.code,
    `${rpc} returned PGRST202 — the RPC signature in supabase/migrations changed ` +
      `and RPC_ARGS in this file is stale. This is not a permission result.`,
  ).not.toBe("PGRST202");
}

test.describe("anonymous callers", () => {
  test("TC-E01 anon cannot call create_trip", async ({ request }) => {
    const response = await rest(request, "rpc/create_trip", {
      method: "POST",
      headers: anonHeaders(),
      data: RPC_ARGS.create_trip,
    });

    expect(response.ok()).toBe(false);
    const body = (await response.json()) as PostgrestError;
    assertNotSignatureDrift("create_trip", body);
    expect(body.code).toBe("42501");
    expect(body.message).toContain("create_trip");
  });

  test("TC-E02 anon cannot call any of the other RPCs", async ({ request }) => {
    const rpcs = [
      "update_trip",
      "trip_days_at_risk",
      "move_activity",
      "preview_invite",
      "join_trip_by_invite",
      "create_expense",
      "update_expense",
    ];

    for (const rpc of rpcs) {
      const response = await rest(request, `rpc/${rpc}`, {
        method: "POST",
        headers: anonHeaders(),
        data: RPC_ARGS[rpc],
      });
      const body = (await response.json()) as PostgrestError;
      expect(response.ok(), `${rpc} should refuse an anon caller`).toBe(false);
      assertNotSignatureDrift(rpc, body);
      expect(body.code, `${rpc} should fail with 42501`).toBe("42501");
    }
  });

  test("TC-E03 anon cannot read trips", async ({ request }) => {
    const response = await rest(request, "trips?select=id", {
      headers: anonHeaders(),
    });

    // An empty 200 is the only acceptable answer: an error would confirm the
    // table exists and has rows worth protecting.
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual([]);
  });
});

test.describe("cross-account reads", () => {
  test("TC-E04 non-members cannot read someone else's trip", async ({ request }) => {
    const token = await accessToken("editor");
    test.skip(!token || !TRIP_ID, "Needs E2E_EDITOR_* and E2E_TRIP_ID.");

    const response = await rest(request, `trips?id=eq.${TRIP_ID}&select=id`, {
      headers: authHeaders(token!),
    });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  test("TC-E05 non-members cannot read days", async ({ request }) => {
    const token = await accessToken("editor");
    test.skip(!token || !TRIP_ID, "Needs E2E_EDITOR_* and E2E_TRIP_ID.");

    const response = await rest(
      request,
      `days?trip_id=eq.${TRIP_ID}&select=id`,
      { headers: authHeaders(token!) },
    );
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  test("TC-E16 profiles are not readable by strangers", async ({ request }) => {
    const token = await accessToken("editor");
    const ownerId = process.env.E2E_OWNER_USER_ID ?? "";
    test.skip(!token || !ownerId, "Needs E2E_EDITOR_* and E2E_OWNER_USER_ID.");

    const response = await rest(request, `users?id=eq.${ownerId}&select=id`, {
      headers: authHeaders(token!),
    });
    expect(response.status()).toBe(200);
    // Before 20260727190000 every authenticated user could read every profile.
    expect(await response.json()).toEqual([]);
  });

  test("TC-E15 profiles are not writable by others", async ({ request }) => {
    const token = await accessToken("editor");
    const ownerId = process.env.E2E_OWNER_USER_ID ?? "";
    test.skip(!token || !ownerId, "Needs E2E_EDITOR_* and E2E_OWNER_USER_ID.");

    const response = await rest(request, `users?id=eq.${ownerId}`, {
      method: "PATCH",
      headers: { ...authHeaders(token!), Prefer: "return=representation" },
      data: { display_name: "pwned" },
    });
    expect(await response.json()).toEqual([]);
  });
});

test.describe("the trip_members guard", () => {
  test("TC-E06 a viewer cannot escalate their own role", async ({ request }) => {
    const token = await accessToken("viewer");
    test.skip(
      !token || !VIEWER_MEMBER_ROW,
      "Needs E2E_VIEWER_* and E2E_VIEWER_MEMBER_ROW_ID.",
    );

    const response = await rest(request, `trip_members?id=eq.${VIEWER_MEMBER_ROW}`, {
      method: "PATCH",
      headers: authHeaders(token!),
      data: { role: "owner" },
    });

    expect(response.ok()).toBe(false);
    const body = (await response.json()) as PostgrestError;
    expect(body.message).toContain("Only the trip owner can change member roles");
  });

  test("TC-E07 attendance on your own row is still allowed", async ({ request }) => {
    const token = await accessToken("viewer");
    test.skip(
      !token || !VIEWER_MEMBER_ROW,
      "Needs E2E_VIEWER_* and E2E_VIEWER_MEMBER_ROW_ID.",
    );

    // The negative control for TC-E06: the guard blocks `role`, not the row.
    const response = await rest(request, `trip_members?id=eq.${VIEWER_MEMBER_ROW}`, {
      method: "PATCH",
      headers: { ...authHeaders(token!), Prefer: "return=representation" },
      data: { attendance: "maybe" },
    });
    expect(response.ok()).toBe(true);
  });
});

test.describe("RPC-level rules", () => {
  test("TC-E13 the one-year cap exists at the database, not just in Zod", async ({
    request,
  }) => {
    const token = await accessToken("owner");
    test.skip(!token, "Needs E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD.");

    const response = await rest(request, "rpc/create_trip", {
      method: "POST",
      headers: authHeaders(token!),
      data: {
        ...RPC_ARGS.create_trip,
        p_name: "Three year trip",
        p_start_date: "2026-01-01",
        p_end_date: "2029-01-01",
      },
    });

    expect(response.ok()).toBe(false);
    const body = (await response.json()) as PostgrestError;
    assertNotSignatureDrift("create_trip", body);
    expect(body.message).toContain("longer than a year");
  });

  test("TC-E14 a non-owner cannot reconcile days via update_trip", async ({
    request,
  }) => {
    const token = await accessToken("editor");
    test.skip(!token || !TRIP_ID, "Needs E2E_EDITOR_* and E2E_TRIP_ID.");

    const response = await rest(request, "rpc/update_trip", {
      method: "POST",
      headers: authHeaders(token!),
      data: { ...RPC_ARGS.update_trip, p_trip_id: TRIP_ID, p_end_date: "2026-08-15" },
    });

    expect(response.ok()).toBe(false);
    const body = (await response.json()) as PostgrestError;
    assertNotSignatureDrift("update_trip", body);
    expect(body.message).toMatch(/not its organizer|Trip not found/i);
  });

  test("TC-E11 invites are not readable by editors", async ({ request }) => {
    const token = await accessToken("editor");
    test.skip(!token, "Needs E2E_EDITOR_EMAIL / E2E_EDITOR_PASSWORD.");

    const response = await rest(request, "trip_invites?select=id", {
      headers: authHeaders(token!),
    });
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  test.fixme(
    "TC-E12 cross-trip activity move is blocked",
    async () => {
      // Needs two trips the caller belongs to, each with a day — fixtures that
      // do not exist until the invite flow (F3) lands.
    },
  );
});

/**
 * The role rules that live in the server action rather than in Postgres.
 *
 * These cannot be exercised from this file: the thing under test is the action,
 * so they need a signed-in browser session posting the form with the UI
 * bypassed, not a PostgREST call. They are declared here so the sheet shows
 * them as Blocked — a row with no spec at all silently stays "Not Run", which
 * reads as "nobody tried" instead of "not covered yet".
 *
 * Compare TC-E17: bypassing the action and writing directly *succeeds* by
 * design, so these three are the assertions that actually protect roles.
 */
test.describe("server-action role rules", () => {
  test.fixme("TC-E08 viewers cannot write activities through the action", async () => {});
  test.fixme("TC-E09 editors cannot edit trip settings", async () => {});
  test.fixme("TC-E10 editors cannot delete the trip", async () => {});
});

test.describe("documented exceptions", () => {
  test("TC-E17 a member bypassing the action can write activities (by design)", async ({
    request,
  }) => {
    const token = await accessToken("viewer");
    test.skip(!token || !DAY_ID, "Needs E2E_VIEWER_* and E2E_DAY_ID.");

    const response = await rest(request, "activities", {
      method: "POST",
      headers: { ...authHeaders(token!), Prefer: "return=representation" },
      data: { day_id: DAY_ID, title: "TC-E17 direct write" },
    });

    // This SUCCEEDING is the expected result. RLS only asks whether the caller
    // is a member; the role rule lives in the server action (TC-E08). If this
    // ever starts failing, RLS was tightened — check §5.0 before "fixing" it.
    expect(response.ok()).toBe(true);

    const [row] = (await response.json()) as { id: string }[];
    if (row?.id) {
      await rest(request, `activities?id=eq.${row.id}`, {
        method: "DELETE",
        headers: authHeaders(token!),
      });
    }
  });
});

test("the anon key is not a service key", async () => {
  // A service_role key here would silently defeat every test above, because it
  // bypasses RLS entirely. Cheap assertion, catastrophic thing to get wrong.
  const payload = ANON_KEY.split(".")[1];
  test.skip(!payload, "Anon key is not a JWT.");
  const claims = JSON.parse(Buffer.from(payload, "base64").toString("utf8"));
  expect(claims.role).toBe("anon");
});
