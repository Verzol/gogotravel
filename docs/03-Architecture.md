# Architecture Document

### GoGoTravel — Technical Design

|                        |                                               |
| ---------------------- | --------------------------------------------- |
| **Document**     | Architecture / Technical Design Document      |
| **Product**      | GoGoTravel                                    |
| **Version**      | 0.4                                           |
| **Last updated** | 2026-07-27                                    |
| **Status**       | Approved for build — Phase 1 in progress     |
| **Related**      | 01-BRD.md (use cases) · 02-PRD.md (features) · 05-Test-Plan.md (verification) |

> **What this doc is:** the *how* — technology choices, data model, system components, and key flows. Optimized for a solo developer shipping a lean, validation-stage product.
>
> **Building a feature?** §12 maps each use case to its route, server action, tables and guard. **Starting work now?** §13 is the Phase 1 build plan.

---

## 1. Architectural Goals

1. **Ship fast** — minimize backend boilerplate; one person should build the whole thing.
2. **Realtime-friendly** — group collaboration should feel live.
3. **Cheap at low scale** — run on free tiers during validation.
4. **Simple to reason about** — a small, coherent data model shared across four views.
5. **Room to grow** — nothing here blocks later phases (map, AI, mobile).

---

## 2. Technology Stack

| Layer                        | Choice                                  | Rationale                                            |
| ---------------------------- | --------------------------------------- | ---------------------------------------------------- |
| **Frontend framework** | Next.js (App Router) + TypeScript       | UI + API in one codebase; great DX; easy deploy      |
| **UI / styling**       | Tailwind CSS + shadcn/ui                | Clean, fast, looks good without a designer           |
| **Backend**            | Next.js API routes / server actions     | Co-located with frontend; no separate service to run |
| **Database**           | PostgreSQL (via Supabase)               | Relational fit for the data model; robust            |
| **Auth**               | Supabase Auth                           | Email + Google login out of the box                  |
| **Realtime**           | Supabase Realtime                       | Live updates via Postgres change subscriptions       |
| **Authorization**      | Server actions, with RLS underneath      | Product rules in the action; RLS enforces members-only as a backstop (§5.0) |
| **Maps**               | Mapbox GL JS (or MapLibre + a geocoder) | Pins, geocoding; generous free tier                  |
| **Hosting**            | Vercel                                  | Push-to-deploy; free tier fits validation            |
| **File storage**       | Supabase Storage                        | Cover images, avatars                                |

> **Why Supabase:** it collapses auth + database + realtime + storage + row-level security into one managed service, which removes most of the backend work for a solo builder. If you later want fully self-hosted/free, the Postgres schema ports directly and Mapbox → MapLibre.

**Alternative considered:** a separate Node/Express + custom auth backend. Rejected for v1 — too much boilerplate for a validation build.

---

## 3. High-Level System Diagram

```mermaid
flowchart TD
    subgraph Client["Browser (Next.js + React)"]
        UI["Trip UI: Timeline · Map · Budget · People"]
        Share["Public Share View (read-only)"]
    end

    subgraph Vercel["Vercel (hosting)"]
        SSR["Next.js SSR / API routes / Server Actions"]
    end

    subgraph Supabase["Supabase"]
        Auth["Auth (email + Google)"]
        DB[("PostgreSQL + RLS")]
        RT["Realtime (change feeds)"]
        Storage["Storage (images)"]
    end

    Mapbox["Mapbox GL (maps + geocoding)"]

    UI --> SSR
    Share --> SSR
    SSR --> Auth
    SSR --> DB
    UI <-->|live updates| RT
    RT --- DB
    UI --> Mapbox
    UI --> Storage
```

---

## 4. Data Model

### 4.1 Entity-Relationship Diagram

```mermaid
erDiagram
    USER ||--o{ TRIP_MEMBER : "is"
    TRIP ||--o{ TRIP_MEMBER : "has"
    TRIP ||--o{ TRIP_INVITE : "has"
    TRIP ||--o{ DAY : "contains"
    DAY ||--o{ ACTIVITY : "contains"
    TRIP ||--o{ PLACE : "has"
    PLACE ||--o{ ACTIVITY : "linked by"
    TRIP ||--o{ EXPENSE : "has"
    ACTIVITY ||--o{ EXPENSE : "may cost"
    EXPENSE ||--o{ EXPENSE_SHARE : "splits into"
    USER ||--o{ EXPENSE_SHARE : "owes"
    ACTIVITY ||--o{ VOTE : "receives"
    ACTIVITY ||--o{ COMMENT : "receives"
    USER ||--o{ VOTE : "casts"
    USER ||--o{ COMMENT : "writes"

    USER {
        uuid id PK
        string email
        string display_name
        string avatar_url
    }
    TRIP {
        uuid id PK
        uuid owner_id FK
        string name
        string destination
        date start_date
        date end_date
        string currency
        string cover_url
        bool is_public
        string public_slug
    }
    TRIP_MEMBER {
        uuid id PK
        uuid trip_id FK
        uuid user_id FK
        string role
        string attendance
    }
    TRIP_INVITE {
        uuid id PK
        uuid trip_id FK
        uuid token
        string role
        uuid created_by FK
        timestamp expires_at
        timestamp revoked_at
    }
    DAY {
        uuid id PK
        uuid trip_id FK
        date date
        string note
    }
    ACTIVITY {
        uuid id PK
        uuid day_id FK
        uuid place_id FK
        string title
        time start_time
        string category
        string status
        int sort_order
        string notes
    }
    PLACE {
        uuid id PK
        uuid trip_id FK
        string name
        string address
        float lat
        float lng
        string category
        string notes
    }
    EXPENSE {
        uuid id PK
        uuid trip_id FK
        uuid activity_id FK
        uuid payer_id FK
        decimal amount
        string title
        string split_type
    }
    EXPENSE_SHARE {
        uuid id PK
        uuid expense_id FK
        uuid user_id FK
        decimal share_amount
    }
    VOTE {
        uuid id PK
        uuid activity_id FK
        uuid user_id FK
    }
    COMMENT {
        uuid id PK
        uuid activity_id FK
        uuid user_id FK
        string body
        timestamp created_at
    }
```

### 4.2 Key entities explained

- **Trip** — top-level container. Holds date range, single `currency`, and public-share fields (`is_public`, `public_slug`).
- **TripMember** — join table between User and Trip. Carries `role` (`owner`/`editor`/`viewer`) and `attendance` (`going`/`maybe`/`no`). All authorization keys off this table.
- **TripInvite** — a shareable invite link (v1 has no email invitations). The `token` maps a URL to a trip with a baked-in `role`; the owner can revoke (`revoked_at`) or expire it. Joining is done via a `SECURITY DEFINER` RPC (`join_trip_by_invite`), so invitees never read this table directly.
- **Day** — auto-created for each date in the trip range; the timeline's backbone.
- **Activity** — the central object. Belongs to a Day, optionally links to a Place and to Expenses. Has `status` (`idea`/`maybe`/`confirmed`) and `sort_order` for drag-and-drop.
- **Place** — a map pin; can be referenced by activities.
- **Expense** + **ExpenseShare** — an expense records who paid; its shares record who owes what. `split_type` is `equal`/`custom`/`subset`. Balances are derived by summing shares vs. payments.
- **Vote / Comment** — lightweight group decision-making on activities.

### 4.3 The unifying relationship

An **Activity** is the join point of all four views:
`Activity → Day` (timeline) · `Activity → Place` (map) · `Activity → Expense` (budget) · `Activity → Vote/Comment` (decisions).
This is what makes the app feel like one tool instead of four.

---

## 5. Authorization Model

### 5.0 Where authorization lives: server-first, RLS as backstop

**Decided 2026-07-27, replacing "authorization is enforced in Postgres, not the app layer".** That earlier sentence described an app where clients talk to Postgres directly. This is not that app, and pretending otherwise cost a day of debugging (§5.4).

**Server actions are the only writer.** Nothing in `frontend/components/` or a page ever imports the Supabase client; every read goes through `lib/data/`, every write through `app/actions/`, and both run on the server. The browser never holds a connection that can write. A lint rule enforces this — see §5.3.

That single fact decides where each rule belongs:

| Layer | Owns | Why there |
|---|---|---|
| **Server action** (`app/actions/`) | The real business rules: who may change a role, who may delete, what a valid split is, what needs confirmation | Readable, testable, and able to explain a refusal in a sentence the person can act on |
| **RLS** | Deny-by-default plus one blunt question: *is the caller a member of this trip?* | A backstop against a mistake in the server layer, and against a key leaking |
| **Trigger** | Rules RLS structurally cannot express, i.e. column-level ones | `trip_members_guard`: attendance yes, role no |

**Why not RLS-first.** Postgres-enforced authorization is genuinely stronger, and it is the right default when untrusted clients query the database directly. It buys much less when every query already passes through trusted server code — and it is not free: nuanced rules become policy expressions that cannot be unit-tested, cannot return a useful message, and fail closed and silently. §5.4 is what that costs when a policy is wrong in a way nobody can see.

**What this does *not* mean.** RLS stays enabled on every table, and every new table still ships policies in the same migration. Deny-by-default is the point: if a server action is ever wrong, or the anon key leaks, the blast radius is "trips I'm a member of" rather than the whole database. Weakening or dropping RLS is not part of this decision.

**The rule of thumb:** if you find yourself encoding *product* logic into a policy expression, it belongs in a server action. If you find yourself relying on a server action to keep one group's trip away from another, that belongs in RLS.

> A consequence worth naming: `expense_shares` (Phase 2) is derived, never hand-edited. Under this stance it is computed and written by a server action, and its policies exist only to stop anyone else touching it.

### 5.1 Row visibility rules

- A row in `TRIP`, `DAY`, `ACTIVITY`, `PLACE`, `EXPENSE`, etc. is readable/writable only if the requesting user has a matching `TRIP_MEMBER` row for that trip.
- **Role checks** gate writes: only `owner`/`editor` may modify the itinerary; only `owner` may manage members, invites, or delete the trip. Per §5.0 these are enforced in the server action, with RLS holding the membership line beneath them. One deliberate exception per the PRD (§2): **viewers may insert expenses** they paid, so Phase 2 must not restrict expense writes to owner/editor.
- **Public share** is the one exception to members-only reads: if `trip.is_public = true`, a read-only projection is exposed via `public_slug` **without** authentication. This is implemented in Phase 4 as a **separate sanitized projection** (`SECURITY DEFINER` view or RPC keyed on the slug) that excludes member PII and (optionally) budget detail. The base-table policies stay members-only — anon users never select raw rows.

**How a request is authorized**

```mermaid
flowchart TD
    R["Request for a row"] --> A{"Anonymous?"}
    A -->|Yes| P{"Public share projection<br/>with a valid slug?"}
    P -->|Yes| OK1["Sanitized read only<br/>(no PII, budget opt-in)"]
    P -->|No| DENY1["Denied"]
    A -->|No| M{"private.is_trip_member(trip_id)?"}
    M -->|No| DENY2["Denied — invisible, not 403"]
    M -->|Yes| W{"Read or write?"}
    W -->|Read| OK2["Allowed"]
    W -->|Write| RO{"private.is_trip_member(...)<br/>satisfied?"}
    RO -->|No| DENY3["Denied"]
    RO -->|Yes| C{"Column-level rule?<br/>(e.g. own role)"}
    C -->|"Blocked by trigger guard"| DENY4["Denied"]
    C -->|OK| OK3["Written"]
```

**Policy matrix.** What RLS itself allows, after `20260727190000` reduced it to membership scoping (§5.0). Every policy is `TO authenticated`, so anonymous requests reach no base table at all. Read this as the *floor*, not the product rule — the column that says who may really do a thing is the one after it.

| Table | SELECT | INSERT | UPDATE | DELETE | Product rule lives in |
|---|---|---|---|---|---|
| `users` | self, or someone you share a trip with | *(trigger only)* | self | none | — |
| `trips` | member | *(RPC only — `create_trip`)* | owner | owner | `actions/trips.ts` |
| `trip_members` | member | *(RPC only)* | self or owner | self or owner | `actions/members.ts` — owner's own row is protected there, and only there |
| `trip_invites` | owner | owner | owner | owner | Not blunted: the row holds the token, and the token *is* the capability |
| `days` | member | member | member | member | `actions/trips.ts` (owner-only edits) |
| `activities` | member | member | member | member | `actions/activities.ts` (owner/editor) |

Phase 2–4 tables follow the same shape — membership in the policy, the rule in the action:

| Table | RLS floor | Product rule |
|---|---|---|
| `places` | member | owner/editor, in the action |
| `expenses` | member | **any member including viewers** may log one (PRD §2); payer-or-owner may edit |
| `expense_shares` | member | Always derived — computed and written by the action, never hand-edited |
| `votes` | member | One per `(activity_id, user_id)`, enforced by a unique index |
| `comments` | member | Author, or the organizer, may delete |

> The `trip_members_guard` trigger is the third layer and does not appear above: RLS lets a member update their own row, and the trigger is what stops them changing `role` while they are in there.

**Helper functions** (all `SECURITY DEFINER`, all in the `private` schema so PostgREST won't expose them):

| Function | Answers | Used by |
|---|---|---|
| `private.is_trip_member(trip_id)` | Am I in this trip at all? | Nearly every policy |
| `private.is_trip_owner(trip_id)` | Am I the organizer? | `trip_members` writes, `trip_invites` |
| `private.day_trip_id(day_id)` | Which trip does this day belong to? | `activities` policies |
| `private.shares_trip_with(user_id)` | Do we plan a trip together? | `users` SELECT |

`private.has_trip_role(trip_id, roles[])` was dropped in `20260727190000`. It existed to put role matrices in policies, which §5.0 decided against; leaving it would invite that back.

### 5.2 Implementation pattern (established in Phase 1)

These conventions exist because of real Postgres/Supabase pitfalls — follow them for every new table:

- **RLS helpers are `SECURITY DEFINER` functions in a `private` schema** (`private.is_trip_member`, `private.is_trip_owner`, `private.day_trip_id`, `private.shares_trip_with`). A policy that subqueries its own table (e.g. `trip_members` policy reading `trip_members`) causes Postgres's *"infinite recursion detected in policy"* error; definer functions bypass RLS and break the cycle. They live in `private` so PostgREST doesn't expose them as RPC endpoints.
- **RLS can't restrict columns**, so row-level UPDATE grants get trigger guards where needed: the `trip_members_guard` trigger lets members update their own `attendance` while blocking them from escalating their own `role`.
- **Profile rows are created by trigger, not by clients**: `handle_new_user()` on `auth.users` inserts the `users` row at signup. There is deliberately no INSERT policy on `users`.
- **Privileged flows are `SECURITY DEFINER` RPCs**, not permissive policies: `join_trip_by_invite(token)` validates the invite and inserts the membership, so `trip_invites` stays owner-only readable.
- **Every write policy has an explicit `WITH CHECK`**, and every new table enables RLS + policies in the same migration as the table itself.
- **Money survives membership changes**: `expense`/`expense_share` rows reference `users` (not `trip_members`), so removing a member revokes access but preserves the group's balances (PRD F6).

**The same six rules, as a lookup table:**

| Problem you'll hit | Pattern to use | Example |
|---|---|---|
| "infinite recursion detected in policy" | `SECURITY DEFINER` helper in `private` | `private.is_trip_member()` |
| RLS can't restrict *columns* | Trigger guard on UPDATE | `trip_members_guard` (attendance yes, role no) |
| Clients must not create profiles | Trigger on `auth.users` | `handle_new_user()` |
| A flow needs rights the user lacks | `SECURITY DEFINER` RPC, narrowly scoped | `join_trip_by_invite(token)` |
| Writes could target another trip | Explicit `WITH CHECK` on every write policy | all tables |
| Removing a member breaks balances | Money references `users`, not `trip_members` | `expenses`, `expense_shares` |
| A policy refuses a row that satisfies it | Narrow `SECURITY DEFINER` RPC that hard-codes `auth.uid()` | `create_trip()` — see §5.4 |

### 5.3 Keeping the boundary enforceable

§5.0 only holds while Supabase stays behind the server layer. That is currently true by discipline — every file importing it is a server module — and discipline is not a guarantee, so it is a lint rule instead.

`eslint.config.mjs` restricts `@supabase/*` and `@/lib/supabase` imports to four places:

| Allowed | Role |
|---|---|
| `lib/supabase/**` | Constructs the clients |
| `lib/data/**` | Reads |
| `lib/auth/**` | Session and role lookups |
| `app/actions/**` | Writes |
| `proxy.ts` | Session refresh on every request |

A component or page that reaches for the Supabase client now fails lint with an explanation. Two things depend on this: the trust model in §5.0 (the browser cannot write), and the cost of ever leaving Supabase — the blast radius of that migration is those four directories, not the app.

### 5.4 Closed: the `trips` INSERT policy refused rows that satisfied it

**Status: resolved by rewrite; the cause is a strong inference, not a proof.** Kept because the reasoning is worth having the next time a policy refuses something it shouldn't.

The first time anything wrote to Postgres, creating a trip failed with:

```
new row violates row-level security policy for table "trips"   (42501)
```

The policy is `FOR INSERT WITH CHECK ((SELECT auth.uid()) = owner_id)`, and `create_trip()` assigns `owner_id` from `auth.uid()` in the same function call. Instrumenting the function to report what Postgres saw at the moment of refusal ruled out every ordinary explanation:

| Suspected | Observed |
|---|---|
| Caller not authenticated | `current_user = authenticated`, `session_user = authenticator` |
| `auth.uid()` returning NULL | returned the caller's id; the function's own NULL check never fired |
| JWT identity mismatch | `jwt_sub` equalled `auth.uid()` exactly |
| Policy missing on the remote database | all four `trips` policies present, INSERT one included, applying to `public` |
| Missing profile row (FK violation) | that would raise 23503, not 42501 |

So the caller satisfied the condition as written, and the write was still refused. Everything that reads through `private.is_trip_member()` works — the timeline, roster and settings pages all load — so the `private` schema, its helpers and the SELECT policies are sound. The defect is specific to this write path.

**What was done:** `create_trip()` became `SECURITY DEFINER` (migration `20260727180000`). It is safe for the reason in §11 — it assigns `owner_id` from `auth.uid()` and never from a parameter, so it cannot be used to create a trip owned by anyone else. Its `auth.uid() IS NULL` check is now load-bearing rather than defensive.

**How it was resolved.** Every policy used `(SELECT auth.uid())` — the subselect form Supabase recommends so the value is cached as an InitPlan rather than re-evaluated per row. `20260727190000` rewrote them all with the plain `auth.uid()` call, and deleting a trip, which goes through `USING (owner_id = auth.uid())`, then worked.

**Why that is inference and not proof.** Deletion was never attempted under the old subselect policy, so we have one working data point rather than a before-and-after. That migration also changed the policies from `TO public` to `TO authenticated`, so two things moved at once — though a `TO public` policy applying to `authenticated` is not a plausible cause of a refusal. Proving it would take a scratch table with both forms of the same policy; not worth doing on a hunch that no longer blocks anything.

**What the diagnostics did settle**, read back from the live database before the aid was removed in `20260727200000`:

- `own_profile_rows: 1` — the account had its profile row, so the foreign-key theory that prompted the `20260727160000` backfill was wrong. That migration is still correct for accounts predating the trigger; it just was not this.
- `db_user: authenticated`, `uid` matching the JWT `sub` — the caller's identity was never in question.
- The rewritten policies are stored exactly as written, `TO authenticated`, permissive.

**If a 42501 appears again:** re-add `rls_diagnostics()` from `20260727180000`, and suspect the policy expression before suspecting the caller.

---

## 6. Key Flows

### 6.1 Create trip & generate days *(UC-04)*

```mermaid
sequenceDiagram
    participant O as Organizer
    participant SA as Server Action
    participant DB as Postgres
    O->>SA: submit trip form (name, destination, dates, currency)
    SA->>SA: validate end_date >= start_date
    SA->>DB: BEGIN
    SA->>DB: INSERT trips
    SA->>DB: INSERT trip_members (role = owner)
    SA->>DB: INSERT days — one per date in range
    SA->>DB: COMMIT
    SA-->>O: redirect to /trips/{id}/timeline
```

| Step | Writes | Guard |
|---|---|---|
| 1 | `trips` | any authenticated user may create |
| 2 | `trip_members` | creator becomes `owner` |
| 3 | `days` | one row per date in `[start_date, end_date]` |
| 4 | — | all three in one transaction; a partial trip is never visible |

### 6.1b Invite & join (link-only in v1) *(UC-07, UC-08, UC-09)*

```mermaid
sequenceDiagram
    participant O as Organizer
    participant App as Next.js
    participant DB as Postgres
    participant F as Invitee
    O->>App: create invite (role editor/viewer)
    App->>DB: INSERT trip_invites (token, role)
    App-->>O: link /join/{token}
    O-->>F: paste link in group chat
    F->>App: GET /join/{token}
    alt signed out
        App->>F: sign up / log in (token kept in the redirect)
    end
    App->>DB: RPC join_trip_by_invite(token)
    DB->>DB: validate: exists, not revoked, not expired
    alt valid
        DB->>DB: INSERT trip_members (invite role) — no-op if already a member
        DB-->>App: trip_id
        App-->>F: redirect to timeline
    else invalid
        DB-->>App: error
        App-->>F: "This invite is no longer valid"
    end
```

> Why an RPC: `trip_invites` stays **owner-only readable**, so an invitee can never enumerate or inspect invites — they can only present a token and be let in.

### 6.2 Realtime edit *(UC-31)*

```mermaid
sequenceDiagram
    participant A as Member A
    participant DB as Postgres
    participant RT as Supabase Realtime
    participant B as Member B
    B->>RT: subscribe to trip channel
    A->>DB: INSERT activity
    DB-->>RT: change event
    RT->>RT: apply RLS to the subscriber
    RT-->>B: activity payload (only if B may read it)
    B->>B: update UI — no refresh
```

### 6.3 Expense split & settlement *(UC-22 – UC-26)*

```mermaid
flowchart TD
    A["Member submits expense"] --> B{"split_type"}
    B -->|equal| C["participants = members going"]
    B -->|subset| D["participants = selected"]
    B -->|custom| E["participants = those given an amount"]
    C --> F["share = amount / n, rounded down to the cent"]
    D --> F
    F --> G["distribute remainder cents,<br/>one each to earliest-joined"]
    E --> H{"sum == amount?"}
    H -->|No| X["Reject — show the difference"]
    H -->|Yes| I["INSERT expense + expense_shares"]
    G --> I
    I --> J["balance[u] = Σ paid[u] − Σ shares[u]"]
    J --> K["greedy settlement:<br/>largest creditor ↔ largest debtor"]
    K --> L["minimal 'X pays Y Z' list"]
```

```mermaid
sequenceDiagram
    participant M as Member
    participant S as Server Action
    participant DB as Postgres
    M->>S: Add expense (amount, payer, split)
    S->>S: compute shares + validate sum
    S->>DB: INSERT expense + expense_shares
    DB-->>S: ok
    S->>DB: SELECT paid & shares per member
    S->>S: balances + greedy settlement (lib/settlement.ts)
    S-->>M: Balances + "who owes whom"
```

**Worked example — €100 dinner, 3 participants, Ana paid**

| Person | Paid | Share | Balance | Settlement |
|---|---:|---:|---:|---|
| Ana (joined 1st) | 100.00 | 33.34 | **+66.66** | receives 33.33 from Ben and 33.33 from Chi |
| Ben | 0.00 | 33.33 | −33.33 | pays Ana 33.33 |
| Chi | 0.00 | 33.33 | −33.33 | pays Ana 33.33 |
| **Σ** | **100.00** | **100.00** | **0.00** | 2 transactions |

> Invariants worth asserting in code: shares sum to the amount, balances sum to zero, and the settlement list has at most *n − 1* transactions.

---

## 7. Application Structure (proposed)

```text
gogotravel/
├─ docs/                      # BRD, PRD, Architecture (this folder)
├─ frontend/                  # Next.js web application
│  ├─ app/
│  │  ├─ (auth)/              # login, signup
│  │  ├─ dashboard/           # user's trips
│  │  ├─ trips/[tripId]/
│  │  │  ├─ timeline/         # F4
│  │  │  ├─ map/              # F5
│  │  │  ├─ budget/           # F6
│  │  │  └─ members/          # F3
│  │  ├─ share/[slug]/        # F8 public read-only view
│  │  └─ actions/             # server actions
│  ├─ components/             # UI (shadcn-based)
│  ├─ lib/
│  │  ├─ supabase/            # client + server helpers
│  │  ├─ auth/
│  │  └─ settlement.ts        # debt-simplification logic
│  └─ types/                  # shared TypeScript types
└─ supabase/                  # Backend / Database
   ├─ migrations/             # SQL schema + RLS policies
   └─ seed.sql
```

| Folder | Holds | Feature | Rule of thumb |
|---|---|---|---|
| `app/(auth)/` | login, signup | F1 | Auth UI only; session handling in `lib/supabase` |
| `app/dashboard/` | trip list, create form | F2 | Entry point after login |
| `app/trips/[tripId]/timeline` | days + activities | F4 | The default trip view |
| `app/trips/[tripId]/map` | pins, place editor | F5 | Mapbox loads client-side only |
| `app/trips/[tripId]/budget` | expenses, balances, settle-up | F6 | Reads compute via `lib/settlement.ts` |
| `app/trips/[tripId]/members` | members, roles, invites | F3 | Owner-only controls hidden *and* rejected server-side |
| `app/share/[slug]/` | public read-only page | F8 | Anonymous — never uses the authed client |
| `app/actions/` | all mutations | all | **Every write goes here**, never client-side inserts |
| `lib/supabase/` | client/server helpers | — | One server client per request |
| `lib/settlement.ts` | balances + greedy settlement | F6 | Pure functions; easy to hand-check |
| `types/database.ts` | generated DB types | — | Regenerate on every schema change |
| `supabase/migrations/` | schema + RLS | all | Table and its policies in the *same* file |

---

## 8. Build Phases (technical)

| Phase                   | Delivers                                                   | Features   | Use cases      | Done when                                                      |
| ----------------------- | ---------------------------------------------------------- | ---------- | -------------- | -------------------------------------------------------------- |
| **0. Setup**      | Repo, Next.js, Supabase project, auth, deploy pipeline     | F1         | UC-01, UC-02   | A stranger can sign up on the deployed URL                     |
| **1. Spine**      | Trips, members, invite links, days, timeline w/ activities | F2, F3, F4 | UC-03 – UC-18 | A real group plans a real trip end-to-end                      |
| **2. Money**      | Expenses, splitting, balances, settlement                  | F6         | UC-22 – UC-26 | A trip's balances match a hand-checked spreadsheet             |
| **3. Map**        | Places, pins, activity↔place linking                      | F5         | UC-19 – UC-21 | Timeline items show their location, pins show their activities |
| **4. Group loop** | Voting, comments, public share view, realtime polish       | F7, F8, F9 | UC-27 – UC-31 | The share link is worth pasting into a group chat              |

**Schema arriving per phase**

```mermaid
flowchart LR
    P0["Phase 0<br/>auth.users → users"] --> P1["Phase 1<br/>trips · trip_members<br/>trip_invites · days · activities"]
    P1 --> P2["Phase 2<br/>expenses · expense_shares"]
    P2 --> P3["Phase 3<br/>places<br/>activities.place_id"]
    P3 --> P4["Phase 4<br/>votes · comments<br/>public share projection"]
```

> Ship Phase 1 to real testers before building Phase 2. Realtime (F9) comes largely free with Supabase and can be layered in early. Tables that don't exist yet — `places`, `expenses`, `votes`, `comments` — must not be assumed present; check `supabase/migrations/` first.

---

## 9. Non-Functional / Cross-Cutting

| Area | Approach | Concretely |
|---|---|---|
| **Security** | Defence at the data layer | RLS on every table; public view is a sanitized projection; no secrets in the client bundle |
| **Performance** | Server-render, index, limit | SSR trip views; index FKs (`trip_id`, `day_id`); paginate long lists |
| **Mobile-first** | Tailwind responsive | The share view is optimized for phones |
| **Observability** | Light at validation scale | Vercel + Supabase dashboards only |
| **Metrics** | SQL over our own tables | `last_seen_at` on membership covers return visits (BRD §7) |
| **Data integrity** | FKs + cascades, with one exception | Deleting a trip cascades to days/activities/expenses; removing a **member** does *not* cascade into money |
| **Cross-table consistency** | Trigger/check constraints | When Phase 2 adds `expenses` carrying both `trip_id` and `activity_id`, enforce that the activity belongs to the same trip |

---

## 10. Future / Deferred (post-validation)

| Deferred item | Why not now | What would trigger it |
|---|---|---|
| AI itinerary drafting ("3 days in Kyoto, food + temples, $800") | Validation first; big surface area | Groups say the blank timeline is the hard part |
| Auto travel-time between places & feasibility warnings | Needs routing APIs and good place data | Map (Phase 3) gets real use |
| Multi-currency with live FX | FX complexity, rounding, history | A cross-border trip appears in testing |
| Booking / email-parsing integrations | Parsing and auth surface is large | Users keep pasting confirmation emails |
| Native mobile apps or PWA offline mode | Responsive web is enough at this stage | Offline complaints on real trips |
| In-app settlement / payments | Legal and compliance scope | Settlement gets used and people ask to pay in-app |
| Ownership transfer | Rare in small groups | An organizer drops out mid-planning |

---

## 11. Key Technical Decisions (log)

| Decision                | Choice                                                                     | Why                                                                                       |
| ----------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Repository structure    | Monorepo (frontend/ & supabase/)                                           | Cleaner root directory, better separation of frontend vs DB config                        |
| Backend approach        | Supabase (BaaS) vs custom server                                           | Solo-dev speed; auth+DB+realtime included                                                 |
| Backend, revisited 2026-07-27 | Keep Supabase                                                        | Nothing on the roadmap (§10) needs a custom backend: AI drafting, routing, FX and email parsing are all outbound calls or webhooks, and mobile is a Supabase *strength*. Rewriting auth alone — confirmation, reset, refresh, OAuth — is weeks of re-solving a solved problem mid-validation. What would change the answer: a public partner API needing keys and rate limits, heavy transactional business logic, or data that stops being relational |
| Authorization stance    | Server-first, RLS as backstop (§5.0)                                      | Every query already passes through trusted server code, so Postgres-enforced *product* rules buy little and cost much: they can't be unit-tested, can't explain a refusal, and fail closed and silently (§5.4 is the bill). RLS stays on every table for deny-by-default |
| Boundary enforcement    | `no-restricted-imports` on `@supabase/*`                                  | The server-first model is only true while the client cannot reach the database; a lint rule is cheaper than remembering (§5.3) |
| Rendering               | Next.js SSR + server actions                                               | Fast, SEO-friendly share pages, less API glue                                             |
| Maps                    | Mapbox (v1)                                                                | Best DX; MapLibre is the free fallback                                                    |
| Currency                | Single per trip (v1)                                                       | Avoids FX complexity during validation                                                    |
| Invitations             | Shareable links only (v1)                                                  | Matches group-chat behavior; avoids email-service dependency                              |
| Expense participants    | Signed-up members only (v1)                                                | Simpler model/settlement; share view covers passive people                                |
| Member removal & money  | Access revoked, financial records preserved                                | Balances must stay correct; money history is immutable to membership                      |
| RLS implementation      | `SECURITY DEFINER` helpers in `private` schema + trigger guards + RPCs | Avoids policy recursion; RLS can't restrict columns; privileged flows stay narrow (§5.2) |
| Signup profile creation | Trigger on`auth.users`, plus a one-off backfill                          | Clients can't insert profiles; no INSERT policy needed on`users`. The trigger only ever fires for *new* accounts, so `20260727160000` backfills any that predate it and makes the trigger `ON CONFLICT DO NOTHING` |
| `create_trip` privilege | `SECURITY DEFINER` rather than invoker                                   | Its `trips` insert was refused with 42501 while satisfying the policy — see §5.4 below. Safe because the function assigns `owner_id` from `auth.uid()` itself |
| Timeline drag scope, 2026-07-28 | Timed cards change day only; free reordering is the untimed tray | `move_activity()` renumbers by `start_time ASC NULLS LAST, sort_order`, and `compareActivities()` mirrors it — the clock wins. So a timed card dropped into an arbitrary slot re-sorts on the next read and visibly snaps back. Letting the drop clear `start_time` would mutate data nobody asked to change; a per-day manual-order mode needs schema Phase 1 does not have. Restricting the gesture is the honest option, and the two buckets were already on screen |
| `move_activity` privilege, 2026-07-28 | Stays `SECURITY INVOKER`, but stops calling `private.*` | Its cross-trip guard called `private.day_trip_id()`, which failed with 42501 for `authenticated` — a policy expression may call into `private`, a function body invoked directly may not. `SECURITY DEFINER` would have bought the fix by discarding the RLS backstop; reading `trip_id` from `days` keeps it, because that read *is* the membership check (`20260728120000`) |
| Metrics                 | SQL over own tables (v1)                                                   | Validation-scale; no analytics integration yet                                            |

---

## 12. Use Case → Implementation Map

Where each use case from **BRD §6** actually lives. Routes are under `frontend/app/`; mutations are server actions in `app/actions/`. "Guard" is the rule that must hold in Postgres — RLS policy, trigger, or `SECURITY DEFINER` RPC (§5.2).

| UC                         | Route / entry point         | Mutation                                | Tables touched                        | Guard                                                                      |
| -------------------------- | --------------------------- | --------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------- |
| UC-01 Sign up              | `(auth)/signup`           | Supabase Auth                           | `auth.users` → `users`           | `handle_new_user()` trigger creates the profile                          |
| UC-02 Log in/out           | `(auth)/login`            | Supabase Auth                           | —                                    | middleware redirects unauthenticated private routes                        |
| UC-03 Dashboard            | `dashboard/`              | read                                    | `trips`, `trip_members`           | SELECT via`private.is_trip_member`                                       |
| UC-04 Create trip          | `dashboard/` → form      | `createTrip` → `create_trip` RPC    | `trips`, `trip_members`, `days` | insert trip + owner membership + one day per date, one transaction         |
| UC-05 Edit trip            | `trips/[tripId]/settings` | `updateTrip` → `update_trip` RPC    | `trips`, `days`                   | `private.is_trip_owner`; date change reconciles `days`, and dropping a planned day needs confirmation (`trip_days_at_risk`) |
| UC-06 Delete trip          | `trips/[tripId]/settings` | `deleteTrip`                          | `trips` (cascades)                  | owner-only; FK`ON DELETE CASCADE`                                        |
| UC-07 Invite link          | `trips/[tripId]/members`  | `createInvite`                        | `trip_invites`                      | owner-only insert; table is owner-readable only                            |
| UC-08 Join by link         | `join/[token]`            | RPC`join_trip_by_invite`              | `trip_invites`, `trip_members`    | `SECURITY DEFINER`; validates not revoked/expired; idempotent            |
| UC-09 Revoke invite        | `trips/[tripId]/members`  | `revokeInvite`                        | `trip_invites`                      | owner-only; sets`revoked_at`                                             |
| UC-10 Change role          | `trips/[tripId]/members`  | `updateMemberRole`                    | `trip_members`                      | owner-only;`trip_members_guard` blocks self-escalation                   |
| UC-11 Remove member        | `trips/[tripId]/members`  | `removeMember`                        | `trip_members`                      | owner-only;**no cascade into `expenses`/`expense_shares`**       |
| UC-12 Attendance           | `trips/[tripId]/members`  | `setAttendance`                       | `trip_members`                      | self-row update; guard allows`attendance`, blocks `role`               |
| UC-13 Leave trip           | `trips/[tripId]/members`  | `leaveTrip`                           | `trip_members`                      | delete own row; rejected if`role = owner`                                |
| UC-14 View timeline        | `trips/[tripId]/timeline` | read                                    | `days`, `activities`, `places`  | member SELECT via`private.day_trip_id`                                   |
| UC-15 Add activity         | timeline                    | `createActivity`                      | `activities`                        | member in RLS; owner/editor in the action (§5.0)                          |
| UC-16 Edit/delete activity | timeline                    | `updateActivity` / `deleteActivity` | `activities`                        | editor+; delete cascades votes/comments, nulls`expenses.activity_id`     |
| UC-17 Activity status      | timeline                    | `setActivityStatus`                   | `activities`                        | editor+                                                                    |
| UC-18 Reorder / move       | timeline (drag)             | `moveActivity`                        | `activities`                        | editor+; updates`day_id` + `sort_order`                                |
| UC-19 Add place            | `trips/[tripId]/map`      | `createPlace`                         | `places`                            | editor+; geocode client-side (Mapbox)                                      |
| UC-20 Link place           | timeline / map              | `linkActivityPlace`                   | `activities.place_id`               | editor+; place must belong to the same trip                                |
| UC-21 Browse map           | `trips/[tripId]/map`      | read                                    | `places`, `activities`            | member SELECT                                                              |
| UC-22 Log expense          | `trips/[tripId]/budget`   | `createExpense`                       | `expenses`, `expense_shares`      | member-wide INSERT (viewers included); shares computed server-side         |
| UC-23 Split subset/custom  | budget form                 | `createExpense`                       | `expense_shares`                    | server validates shares sum to`amount`                                   |
| UC-24 Edit/delete expense  | budget                      | `updateExpense` / `deleteExpense`   | `expenses`, `expense_shares`      | `payer_id = auth.uid()` OR owner; shares recomputed                      |
| UC-25 Balance              | `trips/[tripId]/budget`   | read + compute                          | `expenses`, `expense_shares`      | `lib/settlement.ts`: balance = paid − owed                              |
| UC-26 Settlement           | `trips/[tripId]/budget`   | compute                                 | —                                    | `lib/settlement.ts` greedy simplification (§6.3)                        |
| UC-27 Vote                 | timeline / activity         | `toggleVote`                          | `votes`                             | member; unique`(activity_id, user_id)`                                   |
| UC-28 Comment              | activity                    | `addComment` / `deleteComment`      | `comments`                          | member insert; delete = author or owner                                    |
| UC-29 Publish share        | `trips/[tripId]/settings` | `setPublicShare`                      | `trips.is_public`, `public_slug`  | owner-only; slug is random and unguessable                                 |
| UC-30 Public page          | `share/[slug]`            | read (anon)                             | sanitized projection                  | `SECURITY DEFINER` view/RPC keyed on slug; base tables stay members-only |
| UC-31 Realtime             | all trip views              | subscribe                               | change feed per trip                  | Realtime respects RLS — subscribers only receive rows they may read       |

**Two rules this table encodes** — worth remembering when adding anything new:

1. **Validation happens server-side.** Client forms may pre-validate for UX, but split sums, role checks, and ownership are decided in the server action or in Postgres.
2. **Every new table gets RLS + policies in the same migration** as the table (§5.2). No exceptions.

---

## 13. Phase 1 Build Plan (current)

Phase 1 delivers UC-03 to UC-18: trips, members and invites, days and the activity timeline.

**Already in the repo**

| Item | State |
|---|---|
| `supabase/migrations/20260727094000_phase1_spine.sql` | 6 tables (`users`, `trips`, `trip_members`, `trip_invites`, `days`, `activities`), indexes, `updated_at` triggers |
| RLS | Enabled on all 6 tables, reduced to membership scoping in `20260727190000` (§5.0); helpers `is_trip_member`, `is_trip_owner`, `day_trip_id`, `shares_trip_with` in `private` |
| Triggers | `handle_new_user()` on `auth.users`; `trip_members_guard` against self-role-escalation |
| RPCs | `join_trip_by_invite`, `create_trip`, `update_trip`, `trip_days_at_risk`, `move_activity`, `preview_invite`, and `rls_diagnostics` (development aid, §5.4). All revoked from `anon` and granted to `authenticated` |
| Frontend | Auth, dashboard, trips, timeline, members and invites all wired to Postgres. No mock layer remains |
| `frontend/types/database.ts` | Generated, untracked in git |

**Three RPCs are `SECURITY DEFINER`.** `join_trip_by_invite` and `preview_invite`, because an invite holder is by definition not yet a member and so has no RLS read path to the trip. And `create_trip`, for the reason recorded in §11 — its insert was refused by a policy it satisfied. The rest are `SECURITY INVOKER`: they exist for atomicity, not privilege, and RLS still applies inside them.

Each one hard-codes the identity it acts for (`auth.uid()`), never taking it from a parameter. That is the property that keeps a definer function from becoming a way to act as someone else, and it is the bar any future one has to clear.

**Build order** — each step ends with something testable in the browser.

| # | Step | Delivers | Depends on | State |
|---|---|---|---|---|
| 1 | Add `@supabase/supabase-js` and `@supabase/ssr`; create `lib/supabase/{client,server}.ts` and middleware for session refresh | Authenticated requests | — | Done |
| 2 | `(auth)/login`, `(auth)/signup`, sign-out; redirect unauthenticated private routes back after login | UC-01, UC-02 | 1 | Done |
| 3 | `dashboard/` list + `createTrip` action (trip, owner membership, days in one transaction) | UC-03, UC-04 | 2 | Done — `create_trip` RPC |
| 4 | `trips/[tripId]/settings`: `updateTrip` with day reconciliation, `deleteTrip` | UC-05, UC-06 | 3 | Done — dropping a planned day asks first (F2 AC5) |
| 5 | `trips/[tripId]/timeline`: read days and activities; `createActivity`, `updateActivity`, `deleteActivity`, `setActivityStatus` | UC-14 to UC-17 | 3 | Done |
| 6 | Drag and drop with `moveActivity` (day_id + sort_order) | UC-18 | 5 | Done — dnd-kit, one context over all days. Fixing the RPC was part of it: see the decision log |
| 7 | `trips/[tripId]/members`: roster, `createInvite`, `revokeInvite`, `updateMemberRole`, `removeMember`, `setAttendance`, `leaveTrip` | UC-07, UC-09 to UC-13 | 3 | Done |
| 8 | `join/[token]` calling the `join_trip_by_invite` RPC, token preserved across the auth redirect | UC-08 | 2, 7 | Done |
| 9 | Role pass: hide owner and editor controls for lower roles, and verify each blocked action also fails server-side | PRD §7 check 2 | 5, 7 | **In progress** — audit found no gaps: every mutating action guards with `requireTripRole`, and every control is gated in the UI. What was missing was proof. TC-C04 and TC-B16 now walk a real second member through an invite; TC-E08 to TC-E10 remain the gap |

**Where each use case stands** — the checklist to verify against. Test cases per row are in `05-Test-Plan.md`.

| UC | What it is | State | Verify with |
|---|---|---|---|
| UC-01 | Sign up | **Done** — profile row created by trigger; cloud requires email confirmation | TC-A01 to TC-A05 |
| UC-02 | Log in / out, redirect back | **Done** | TC-A06 to TC-A14 |
| UC-03 | Dashboard list | **Done** — real counts for days and members | TC-B02, TC-B18 |
| UC-04 | Create trip | **Done** — `create_trip` RPC, one day per date | TC-B01, TC-B03 to TC-B07 |
| UC-05 | Edit trip + day reconciliation | **Done** — dropping a planned day asks first | TC-B08 to TC-B12 |
| UC-06 | Delete trip | **Done** — typed confirmation checked against the stored name | TC-B13 to TC-B15 |
| UC-14 | View timeline | **Done** — days and activities read from Postgres | TC-C01 to TC-C04 |
| UC-15 | Add activity | **Done** — appended to the end of its day, status `idea` | TC-C05 to TC-C08 |
| UC-16 | Edit / delete activity | **Done** — editing cannot change `day_id`; that is UC-18 | TC-C10, TC-C11 |
| UC-17 | Activity status | **Done** | TC-C09 |
| UC-18 | Reorder / move | **Done** — pointer and keyboard, optimistic with rollback. Timed cards change day only; the tray reorders freely | TC-C12, TC-C13 |
| UC-07 | Create invite link | **Done** — token left to `gen_random_uuid()` | TC-D04, TC-D05 |
| UC-08 | Join by link | **Done** — `preview_invite` to show it, `join_trip_by_invite` to accept | TC-D06 to TC-D09 |
| UC-09 | Revoke invite | **Done** — sets `revoked_at`, keeps the row | TC-D10 |
| UC-10 | Change role | **Done** — the organizer's own row is refused in the action, since RLS alone would allow it | TC-D11, TC-E06 |
| UC-11 | Remove member | **Done** — same own-row guard | TC-D12 |
| UC-12 | Attendance | **Done** — roster and "you" both from the session | TC-D01 to TC-D03, TC-D13 |
| UC-13 | Leave trip | **Done** — organizer refused with an explanation | TC-D14, TC-D15 |

> Phase 1 now has one gap: the role pass (step 9), and it is a verification gap rather than a code one — the audit for it found the guards and the gating already complete. `lib/mock/fixtures.ts` is deleted — every read is against Postgres.
>
> Step 6 is also the cautionary tale for step 9. `move_activity` had been "done" since `20260727150000` and had never once succeeded — no UI called it, and suite E only asserts that *anon* is refused, which the EXECUTE grant does by itself. A guard nothing exercises is a guard nobody has checked, which is exactly what step 9 is for.

**Phase 1 exit criteria**

| # | Criterion |
|---|---|
| 1 | A real group plans a real trip end to end without the developer intervening |
| 2 | All F2, F3, F4 acceptance criteria pass on mobile and desktop |
| 3 | Viewer, editor and owner behave correctly, verified server-side |
| 4 | Deployed on Vercel with both `NEXT_PUBLIC_*` env vars set |
| 5 | No schema drift: everything in `supabase/migrations/`, types regenerated and committed |

Not in Phase 1: expenses, places, votes, comments, the public share view. Those tables do not exist yet — check `supabase/migrations/` before assuming otherwise.

---

*This is a living document. Update the decision log (§11) as choices are revisited, §12 when a route or action lands, and §13 as Phase 1 steps complete.*
