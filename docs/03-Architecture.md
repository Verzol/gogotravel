# Architecture Document

### GoGoTravel — Technical Design

|                        |                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------- |
| **Document**     | Architecture / Technical Design Document                                        |
| **Product**      | GoGoTravel                                                                      |
| **Version**      | 0.4                                                                             |
| **Last updated** | 2026-07-27                                                                      |
| **Status**       | Approved for build — Phase 1 in progress                                       |
| **Related**      | 01-BRD.md (use cases) · 02-PRD.md (features) · 05-Test-Plan.md (verification) |

> **What this doc is:** the *how* — technology choices, data model, system components, and key flows. Optimized for a solo developer shipping a lean, validation-stage product.
>
> **Building a feature?** §10 maps each use case to its route, server action, tables and guard. **Want live pass/fail status?** See `05-Test-Plan.md` and the status line in `CLAUDE.md`.

---

## 1. Architectural Goals

1. **Ship fast** — minimize backend boilerplate; one person should build the whole thing.
2. **Realtime-friendly** — group collaboration should feel live.
3. **Cheap at low scale** — run on free tiers during validation.
4. **Simple to reason about** — a small, coherent data model shared across four views.
5. **Room to grow** — nothing here blocks later phases (map, AI, mobile).

---

## 2. Technology Stack

| Layer                        | Choice                                           | Rationale                                                                            |
| ---------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| **Frontend framework** | Next.js 16 (App Router) + TypeScript, React 19   | UI + API in one codebase; great DX; easy deploy                                      |
| **UI / styling**       | Tailwind CSS v4 + shadcn/ui +`@base-ui/react`  | Clean, fast, looks good without a designer                                           |
| **Drag and drop**      | `@dnd-kit/core`, `/sortable`, `/utilities` | Pointer + keyboard sensors and aria announcements out of the box (UC-18)             |
| **Forms / validation** | `zod`                                          | Every server action parses its input before touching Postgres                        |
| **Backend**            | Next.js server actions                           | Co-located with frontend; no separate service to run                                 |
| **Database**           | PostgreSQL (via Supabase)                        | Relational fit for the data model; robust                                            |
| **Auth**               | Supabase Auth                                    | Email + Google login out of the box                                                  |
| **Realtime**           | Supabase Realtime                                | Live updates via Postgres change subscriptions. Deferred past Phase 1, not yet wired |
| **Authorization**      | Server actions, with RLS underneath              | Product rules in the action; RLS enforces members-only as a backstop (§5.0)         |
| **Maps**               | Mapbox GL JS (or MapLibre + a geocoder)          | Pins, geocoding; generous free tier. Phase 2, not built                              |
| **Hosting**            | Vercel, **deployed beside `ap-southeast-1`**   | Push-to-deploy; free tier fits validation. The region is not a detail — the server must sit next to the database or every page pays five trans-Pacific round trips per request (§8.1) |
| **File storage**       | Supabase Storage                                 | Cover images, avatars, not yet used                                                  |
| **Testing**            | Playwright                                       | End to end only, no unit runner. See §7.2                                           |
| **CI**                 | GitHub Actions                                   | Runs the Playwright suite on every push/PR. See §7.2                                |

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
    TRIP ||--o{ ACTIVITY : "scopes"
    DAY |o--o{ ACTIVITY : "schedules"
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
        uuid trip_id FK
        uuid day_id FK "null = unscheduled pool"
        uuid place_id FK
        string title
        time start_time
        time end_time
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
- **Activity** — the central object. Carries its own `trip_id`; `day_id` is nullable, and a null one means the activity sits in the trip-wide **unscheduled pool** — an idea captured before anyone picked a date for it. Optionally links to a Place and to Expenses. Has `status` (`idea`/`maybe`/`confirmed`) and `sort_order` for drag-and-drop.
  - `start_time` and `end_time` are both nullable and independent of scheduling: "19:00 dinner" with no end is a complete answer, and a pool card may carry a time before it has a day ("the 09:00 tour, some morning"). A CHECK constraint refuses an end with no start, since that is a broken row rather than a partial one. `end_time < start_time` means the next morning — the overnight sleeper bus — and the rule is implemented once, in `frontend/lib/timeline/time.ts`.
- **Place** — a map pin; can be referenced by activities.
- **Expense** + **ExpenseShare** — an expense records who paid; its shares record who owes what. `split_type` is `equal`/`custom`/`subset`. Balances are derived by summing shares vs. payments.
- **Vote / Comment** — lightweight group decision-making on activities.
- **TripTask** *(proposed, F10 — no migration exists)* — something the trip needs bought or prepared. Carries its own `trip_id`; `activity_id` is nullable, and a null one means a trip-wide chore rather than prep for one activity. Optional `assignee_member_id` (null = unclaimed), optional `estimated_cost` (a plain number — the trip has a single currency), and `done_at`.

### 4.3 The unifying relationship

An **Activity** is the join point of all four views:
`Activity → Day` (timeline) · `Activity → Place` (map) · `Activity → Expense` (budget) · `Activity → Vote/Comment` (decisions).
This is what makes the app feel like one tool instead of four.

Only the Day link is optional. That is deliberate: an activity has to be able to exist before it is scheduled, or capturing an idea would mean committing to a date first — but it must still belong to exactly one trip, which is why `trip_id` sits on the row rather than being reached through the day.

The proposed **TripTask** (F10) repeats this shape one level down: `activity_id` nullable, `trip_id` on the row. It is a third concept rather than a variant of Activity or Expense, because the verbs differ — an idea in the pool gets *scheduled* and climbs onto a day; a task gets *done* and never climbs anywhere; an expense records money that has already moved. Merging any two of them means a flag that the other two have to filter out.

**If it ships, it needs a trigger.** `trip_id` living on the row opens the same hole `activities_sync_trip_id` closes: a client could file a task with an `activity_id` belonging to someone else's trip while claiming its own `trip_id`, and RLS — which only asks whether the caller is a member of `trip_id` — would wave it through. Mirror the existing trigger: a non-null `activity_id` forces `trip_id` to match that activity's.

### 4.4 Schema arrives incrementally

Tables ship with the phase that needs them, not up front. Check `supabase/migrations/` before assuming a table exists.

```mermaid
flowchart LR
    P0["Phase 0<br/>auth.users → users"] --> P1["Phase 1<br/>trips · trip_members<br/>trip_invites · days · activities"]
    P1 --> P2["Phase 2<br/>expenses · expense_shares<br/>fund_contributions · settlements<br/>payment_details"]
    P2 --> P3["Phase 3<br/>places<br/>activities.place_id"]
    P3 --> P4["Phase 4<br/>votes · comments<br/>public share projection"]
```

Phase 2 also adds three columns to `trips` rather than tables of their own — `budget_cents`,
`deposit_per_head_cents` and `budget_closed_at` for the money, each a single scalar per trip that
every reader already holds the row for. `budget_closed_at` is the only one with enforcement behind
it: a guard trigger on the four money tables refuses writes while it is set, because a lock that
only lives in the server action is not a lock for anyone reaching PostgREST directly (TC-E17).

Feature/phase priority (which phase ships when, and why) lives in `02-PRD.md` §4.

**Proposed, unscheduled (2026-07-29).** Two brainstormed features have no migration and no committed phase:

| Feature | Schema it would need | Notes |
|---|---|---|
| F10 Prep list | `trip_tasks` + a `trip_id` sync trigger | Sits with Phase 2 — the payoff is the bridge from an estimated cost into a real expense, which needs `expenses` to exist |
| F11 Member labels | `trip_members.labels TEXT[] DEFAULT '{}'` | One column, no new table, and **no change to `guard_trip_member_update()`** — that trigger only raises when `role`, `user_id` or `trip_id` change, so the existing "Members can update their own row" and "Owners can manage members" policies already cover writing labels. Small enough to land in Phase 1 whenever Members is next opened |
| F12 Overview *(shipped)* | **None** | Every panel is derivable from Phase 1 tables: countdown from `trips.start_date`, roster from `trip_members`, progress from `days`/`activities`, and the recent list from `activities.created_at`/`created_by` (populated — `app/actions/activities.ts:96`) plus `trip_members.created_at`. It is a read model over what already exists, which is most of why it is cheap |

---

## 5. Authorization Model

### 5.0 Where authorization lives: server-first, RLS as backstop

**Decided 2026-07-27, replacing "authorization is enforced in Postgres, not the app layer".** That earlier sentence described an app where clients talk to Postgres directly. This is not that app, and pretending otherwise cost a day of debugging (§11, `create_trip` privilege).

**Server actions are the only writer.** Nothing in `frontend/components/` or a page ever imports the Supabase client; every read goes through `lib/data/`, every write through `app/actions/`, and both run on the server. The browser never holds a connection that can write. A lint rule enforces this — see §5.3.

That single fact decides where each rule belongs:

| Layer                                      | Owns                                                                                                           | Why there                                                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Server action** (`app/actions/`) | The real business rules: who may change a role, who may delete, what a valid split is, what needs confirmation | Readable, testable, and able to explain a refusal in a sentence the person can act on |
| **RLS**                              | Deny-by-default plus one blunt question:*is the caller a member of this trip?*                               | A backstop against a mistake in the server layer, and against a key leaking           |
| **Trigger**                          | Rules RLS structurally cannot express, i.e. column-level ones                                                  | `trip_members_guard`: attendance yes, role no                                       |

**Why not RLS-first.** Postgres-enforced authorization is genuinely stronger, and it is the right default when untrusted clients query the database directly. It buys much less when every query already passes through trusted server code, and it is not free: nuanced rules become policy expressions that cannot be unit-tested, cannot return a useful message, and fail closed and silently. §11's `create_trip` privilege row is what that cost, once, when a policy was wrong in a way nobody could see.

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

| Table            | SELECT                                 | INSERT                            | UPDATE        | DELETE        | Product rule lives in                                                        |
| ---------------- | -------------------------------------- | --------------------------------- | ------------- | ------------- | ---------------------------------------------------------------------------- |
| `users`        | self, or someone you share a trip with | *(trigger only)*                | self          | none          | —                                                                           |
| `trips`        | member                                 | *(RPC only — `create_trip`)* | owner         | owner         | `actions/trips.ts`                                                         |
| `trip_members` | member                                 | *(RPC only)*                    | self or owner | self or owner | `actions/members.ts` — owner's own row is protected there, and only there |
| `trip_invites` | owner                                  | owner                             | owner         | owner         | Not blunted: the row holds the token, and the token*is* the capability     |
| `days`         | member                                 | member                            | member        | member        | `actions/trips.ts` (owner-only edits)                                      |
| `activities`   | member                                 | member                            | member        | member        | `actions/activities.ts` (owner/editor)                                     |

Phase 2–4 tables follow the same shape — membership in the policy, the rule in the action:

| Table              | RLS floor | Product rule                                                                          |
| ------------------ | --------- | ------------------------------------------------------------------------------------- |
| `places`         | member    | owner/editor, in the action                                                           |
| `expenses`       | member    | **any member including viewers** may log one (PRD §2); payer-or-owner may edit |
| `expense_shares` | member    | Always derived — computed and written by the action, never hand-edited               |
| `votes`          | member    | One per`(activity_id, user_id)`, enforced by a unique index                         |
| `comments`       | member    | Author, or the organizer, may delete                                                  |

> The `trip_members_guard` trigger is the third layer and does not appear above: RLS lets a member update their own row, and the trigger is what stops them changing `role` while they are in there. `activities_sync_trip_id` is the same layer for the same reason — RLS scopes an activity by `trip_id`, and the trigger is what stops a client posting a real `day_id` next to a `trip_id` from someone else's trip.

**Helper functions** (all `SECURITY DEFINER`, all in the `private` schema so PostgREST won't expose them):

| Function                              | Answers                             | Used by                                   |
| ------------------------------------- | ----------------------------------- | ----------------------------------------- |
| `private.is_trip_member(trip_id)`   | Am I in this trip at all?           | Nearly every policy                       |
| `private.is_trip_owner(trip_id)`    | Am I the organizer?                 | `trip_members` writes, `trip_invites` |
| `private.shares_trip_with(user_id)` | Do we plan a trip together?         | `users` SELECT                          |
| `private.sync_activity_trip_id()`   | *(trigger)* keep `activities.trip_id` agreeing with the day it is on | `activities_sync_trip_id` |

Two helpers have been retired, both because the question they answered stopped being one policies should ask:

- `private.has_trip_role(trip_id, roles[])`, dropped in `20260727190000` — it existed to put role matrices in policies, which §5.0 decided against.
- `private.day_trip_id(day_id)`, dropped in `20260729160000` — it reached a trip *through* a day, which an activity in the unscheduled pool has no way to do. `activities.trip_id` replaced it.

### 5.2 Implementation pattern (established in Phase 1)

Conventions to follow for every new table, each one a real Postgres/Supabase pitfall already hit once:

| Problem you'll hit                                                           | Pattern to use                                                                      | Example                                          |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------ |
| "infinite recursion detected in policy" (a policy subquerying its own table) | `SECURITY DEFINER` helper in `private`, which bypasses RLS and breaks the cycle | `private.is_trip_member()`                     |
| RLS can't restrict*columns*                                                | Trigger guard on UPDATE                                                             | `trip_members_guard` (attendance yes, role no) |
| Clients must not create profiles                                             | Trigger on`auth.users`, no INSERT policy on `users`                             | `handle_new_user()`                            |
| A flow needs rights the user lacks                                           | `SECURITY DEFINER` RPC, narrowly scoped                                           | `join_trip_by_invite(token)`                   |
| Writes could target another trip                                             | Explicit`WITH CHECK` on every write policy, same migration as the table           | all tables                                       |
| Removing a member breaks balances                                            | Money references`users`, not `trip_members`                                     | `expenses`, `expense_shares`                 |
| A policy refuses a row that satisfies it                                     | Narrow`SECURITY DEFINER` RPC that hard-codes `auth.uid()`                       | `create_trip()` — see §9                     |

### 5.3 Keeping the boundary enforceable

§5.0 only holds while Supabase stays behind the server layer. That is currently true by discipline — every file importing it is a server module — and discipline is not a guarantee, so it is a lint rule instead.

`eslint.config.mjs` restricts `@supabase/*` and `@/lib/supabase` imports to four places:

| Allowed             | Role                             |
| ------------------- | -------------------------------- |
| `lib/supabase/**` | Constructs the clients           |
| `lib/data/**`     | Reads                            |
| `lib/auth/**`     | Session and role lookups         |
| `app/actions/**`  | Writes                           |
| `proxy.ts`        | Session refresh on every request |

A component or page that reaches for the Supabase client now fails lint with an explanation. Two things depend on this: the trust model in §5.0 (the browser cannot write), and the cost of ever leaving Supabase — the blast radius of that migration is those four directories, not the app.

### 5.4 Table privileges are part of the schema (2026-08-10)

§5.0 has three layers — the action, RLS, and triggers for what RLS structurally cannot express. There is a fourth underneath all of them that went unwritten for the whole of Phase 1 and Phase 2: **the API roles need a plain SQL privilege on the table before RLS gets a say.**

Every policy in this schema was written against "the role may touch the table, RLS decides which rows". That was true on the cloud project without any migration saying so, because a Supabase project ships with a default privilege granting `anon`, `authenticated` and `service_role` everything on tables created in `public`. The app ran on that default for its entire life.

The default is neither part of this repository nor stable. Bringing up a local stack on Supabase CLI 2.109.1 produced this:

| `pg_default_acl`, tables created by `postgres` in `public` | `anon` / `authenticated` |
| --- | --- |
| cloud project (older bootstrap) | `arwdDxtm` |
| local stack, CLI 2.109.1 | `Dxtm` |

`Dxtm` is TRUNCATE, REFERENCES, TRIGGER and MAINTAIN — every privilege except the four that matter. The identical migration set therefore produced a working app against cloud and `401` on every read against local.

**Neither check in the repo could see it.** `supabase migration list --linked` matched 19 for 19; `supabase db diff --linked` reported *No schema changes found*. `db diff` compares schema objects, not role privileges, so it will not catch the next one of these either.

The exposure was never local dev. It was that **the cloud project could not have been rebuilt from this repository** — a new project, a region move or a restore into a fresh instance would have come up answering 401 everywhere, with nothing in `supabase/migrations/` to explain why.

`20260810090000_explicit_table_grants.sql` writes the privileges down. It mirrors what cloud already had, so it is a no-op there and changes no behaviour; its `ALTER DEFAULT PRIVILEGES FOR ROLE postgres` is the part that matters going forward, because without it the next Phase 3 `CREATE TABLE` lands with the hardened default and fails as what will look like an RLS bug.

Two things it deliberately does **not** do:

- **It does not tighten anything.** Narrowing the grants would move part of the row-visibility decision out of RLS and into privileges, quietly, inside a commit whose whole purpose was to change nothing. If `anon` should lose INSERT on `expenses`, that deserves its own migration and its own suite-E rows. TC-E03 (`anon cannot read trips`) passes against the local stack *with* these grants, which is the evidence that RLS is still the gate.
- **It does not grant `private`.** `authenticated` has no USAGE on that schema, and that is load-bearing: it is why a SECURITY INVOKER function calling `private.*` fails 42501, which is the constraint that put the "shares add up" check in a deferrable trigger rather than inside `create_expense` (§6.3).

RPC privileges stay exactly as they were — `EXECUTE` revoked from `anon` and granted to `authenticated` one function at a time (§9). There the privilege *is* the authorization boundary, so it is stated per function on purpose.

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

All three inserts happen in one transaction, so a partial trip is never visible.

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

> Invariants worth asserting in code: shares sum to the amount, balances sum to zero, and the settlement list has at most *n − 1* transactions.

---

## 7. Application Structure (as built, Phase 1)

```text
gogotravel/
├─ docs/                        # BRD, PRD, Architecture (this folder), Test Plan
├─ .github/workflows/e2e.yml    # CI: npm ci, Playwright, Sheet writeback (§7.2)
├─ scripts/
│  ├─ seed-test-accounts.py     # creates/repairs the three Playwright login accounts
│  └─ set-github-secrets.ps1    # pushes .env.local values to GitHub Actions secrets
├─ frontend/                    # Next.js web application
│  ├─ app/
│  │  ├─ (auth)/{login,signup}/ # F1
│  │  ├─ dashboard/{,new/}      # F2, trip list, create form
│  │  ├─ trips/[tripId]/
│  │  │  ├─ timeline/           # F4, done
│  │  │  ├─ settings/           # F2 edit/delete
│  │  │  ├─ members/            # F3
│  │  │  ├─ map/                # F5, route exists, not implemented (Phase 2)
│  │  │  └─ budget/             # F6, route exists, not implemented (Phase 2)
│  │  ├─ join/[token]/          # UC-08 invite acceptance
│  │  ├─ share/[slug]/          # F8 public read-only view
│  │  └─ actions/                # server actions, the only writers (§5.0)
│  │     ├─ trips.ts, activities.ts, members.ts, invites.ts, auth.ts
│  ├─ components/
│  │  ├─ timeline/               # DndContext board, unscheduled pool, tickets, day rail
│  │  ├─ trip/, members/, auth/, shared/
│  │  └─ ui/                     # shadcn primitives
│  ├─ lib/
│  │  ├─ supabase/               # client + server helpers (only importers of the SDK, with app/actions/)
│  │  ├─ auth/                   # requireTripRole and friends
│  │  ├─ data/                   # server-side reads (trips.ts, etc.)
│  │  ├─ timeline/               # reorder.ts (bucket → flat p_to_index), time.ts (clock rules)
│  │  ├─ forms.ts, format.ts, utils.ts
│  │  └─ settlement.ts           # debt-simplification logic, stubbed, Phase 2
│  ├─ tests/                      # Playwright, see §7.2
│  └─ types/database.ts          # generated, not committed. Regenerate with `npm run gen:types`
└─ supabase/
   ├─ migrations/                # one file per change, schema + RLS together (§11 has the current inventory)
   └─ seed.sql
```

| Folder                            | Holds                                                                                                            | Feature | Rule of thumb                                                                                                            |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------ |
| `app/(auth)/`                   | login, signup                                                                                                    | F1      | Auth UI only; session handling in`lib/supabase`                                                                        |
| `app/dashboard/`                | trip list, create form                                                                                           | F2      | Entry point after login                                                                                                  |
| `app/trips/[tripId]/timeline`   | days + activities, drag-and-drop                                                                                 | F4      | The default trip view; client boundary starts at`TimelineBoard`                                                        |
| `app/trips/[tripId]/settings`   | edit/delete trip                                                                                                 | F2      | Day reconciliation asks before dropping a planned day                                                                    |
| `app/trips/[tripId]/members`    | members, roles, invites                                                                                          | F3      | Owner-only controls hidden*and* rejected server-side                                                                   |
| `app/trips/[tripId]/map`        | pins, place editor                                                                                               | F5      | Not implemented. Phase 2                                                                                                 |
| `app/trips/[tripId]/budget`     | expenses, balances, settle-up                                                                                    | F6      | Not implemented. Phase 2; reads will compute via`lib/settlement.ts`                                                    |
| `app/share/[slug]/`             | public read-only page                                                                                            | F8      | Anonymous, never uses the authed client                                                                                  |
| `app/actions/`                  | all mutations                                                                                                    | all     | **Every write goes here**, never client-side inserts; enforced by an eslint import-boundary rule (§5.0)           |
| `components/timeline/`          | `TimelineBoard` (owns `DndContext`), `UnscheduledPool`, `MovableTicket`/`SortableTicket`, `DayRail`, `ActivityTicket`, `ActivityTimeChip`, `ActivityQuickActions`, `Add`/`EditActivityDialog` | F4      | `DayRail` and `ActivityTicket` are client components because every card needs a dnd-kit hook. One `DndContext` spans the pool and every day, since moving between them is the point |
| `lib/supabase/`                 | client/server helpers                                                                                            | n/a     | One server client per request                                                                                            |
| `lib/auth/`                     | `requireTripRole` and other guards                                                                             | all     | Called at the top of every mutating action, before any query                                                             |
| `lib/data/`                     | server-side reads (`trips.ts`, …)                                                                             | all     | `compareActivities` re-exports from `lib/timeline/reorder.ts` so client code can share it without importing Supabase |
| `lib/timeline/reorder.ts`       | tray/timed bucket math for drag-and-drop                                                                         | F4      | Mirrors the`ORDER BY` in `move_activity`; the two must change together. Takes a plain activity list, so the pool and a day share it |
| `lib/timeline/time.ts`          | clock arithmetic: overnight ranges, clash detection, the suggested start                                         | F4      | The only implementation of "`end_time` < `start_time` means the next morning"                                       |
| `lib/settlement.ts`             | balances + greedy settlement                                                                                     | F6      | Pure functions, currently stubbed; easy to hand-check once built                                                         |
| `types/database.ts`             | generated DB types                                                                                               | n/a     | Regenerate on every schema change; gitignored                                                                            |
| `supabase/migrations/`          | schema + RLS                                                                                                     | all     | Table and its policies in the*same* file                                                                               |
| `scripts/seed-test-accounts.py` | creates/repairs the owner/editor/viewer logins                                                                   | testing | Re-runnable; only touches roles it actually (re)creates                                                                  |
| `.github/workflows/e2e.yml`     | CI pipeline                                                                                                      | testing | `npm ci` against the committed lockfile, then the full Playwright suite                                                |

### 7.1 What each trip view actually does today

| View          | State                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------ |
| Timeline (F4) | Full CRUD + drag-and-drop reorder/move, unscheduled pool, start/end times, done             |
| Members (F3)  | Invites, roles, removal — the *management* screen. No longer a nav tab; the roster itself moved to Overview |
| Settings (F2) | Edit trip, day reconciliation, delete, done                                                |
| Map (F5)      | Route and empty page only, no pins, no Mapbox integration yet                              |
| Budget (F6)   | Route and empty page only.`settlement.ts` has the algorithm stubbed but nothing calls it |
| Share (F8)    | Public read-only projection, done                                                          |
| Overview (F12) | Countdown, roster, plan progress and a derived recent list, done. Lives at `/trips/[tripId]`, which was a bare `redirect()` before 2026-07-29 |

**The nav changed shape when F12 shipped (2026-07-29).** The four views are Overview · Timeline · Map · Budget. Members is demoted from a top-level tab to the management screen behind Overview — the roster moved onto Overview, `/trips/[tripId]/members` kept invites, roles and removal. `TABS` in `components/trip/trip-nav.tsx` is the single place that defines this, and TC-F05/TC-F06 now assert it by name, so a fifth tab cannot reappear unnoticed.

One subtlety worth keeping: Overview's tab key is the empty string, because it *is* the trip root. A plain `pathname.startsWith()` over the keys therefore matches every sub-route and lights all four tabs at once — the nav resolves the longest match instead, and TC-F06 asserts exactly one `aria-current`.

### 7.2 Testing and CI

**Playwright is the only test runner in this repo. There is no unit test layer.** `frontend/playwright.config.ts` defines four projects:

| Project        | What it covers                                              | Notes                                                                                                                               |
| -------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `setup`      | Signs in once per role (owner/editor/viewer), saves cookies | Everything else depends on this                                                                                                     |
| `api`        | Suite E, PostgREST/RPC calls with no browser at all         | Deliberately talks to the API the way an attacker would, to prove RLS and the action guards hold even without a UI in front of them |
| `chromium`   | Suites A to D, F, the browser-driven specs                  | Desktop viewport, 1280x800                                                                                                          |
| `mobile-390` | Specs tagged`@responsive`                                 | iPhone-14-shaped viewport at exactly 390px, matching TC-F05's requirement                                                           |

Specs live under `frontend/tests/e2e/*.spec.ts`, one file per rough area (`auth`, `trips`, `timeline`, `members`, `journeys`, `regression`, `states-a11y`), plus `tests/api/permissions.spec.ts` for suite E. Every spec title is prefixed with its test-plan case ID (`TC-B01 …`); see `docs/05-Test-Plan.md` §12 for the file-to-section map. Shared setup lives in `tests/support/`: `fixtures.ts` drives trip creation and role-joining through the real UI rather than seeding rows, since RLS means a fixture that inserts directly would need a service key, which defeats the point of suite E. `env.ts` reads the test account credentials.

A custom reporter, `tests/reporters/sheets-reporter.ts`, writes each run's pass/fail back into the Google Sheet built from the test plan, using a service account key. It degrades to a no-op warning if that credential is absent, so a local run without it still works normally.

CI (`.github/workflows/e2e.yml`) runs on every push and pull request against `main`, plus manual dispatch. The job checks out the repo, sets up Node 24 with npm caching, runs `npm ci`, installs Playwright's Chromium, runs the suite, then uploads the HTML report as an artifact. Test account credentials and Supabase keys come from GitHub Actions secrets (`scripts/set-github-secrets.ps1` pushes `.env.local` values there); a missing secret makes the specs that need it skip rather than fail. `npm ci` requires the committed lock file to exactly match `package.json`, so after any dependency change, regenerate `package-lock.json` and verify `npm ci` locally before pushing rather than relying on `npm install` alone (see the decision log, §11).

---

## 8. Non-Functional / Cross-Cutting

| Area                              | Approach                           | Concretely                                                                                                                      |
| --------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Security**                | Defence at the data layer          | RLS on every table; public view is a sanitized projection; no secrets in the client bundle                                      |
| **Performance**             | Server-render, index, limit        | SSR trip views; index FKs (`trip_id`, `day_id`); paginate long lists                                                        |
| **Mobile-first**            | Tailwind responsive                | The share view is optimized for phones                                                                                          |
| **Observability**           | Light at validation scale          | Vercel + Supabase dashboards only                                                                                               |
| **Metrics**                 | SQL over our own tables            | `last_seen_at` on membership covers return visits (BRD §7)                                                                   |
| **Data integrity**          | FKs + cascades, with one exception | Deleting a trip cascades to days/activities/expenses; removing a**member** does *not* cascade into money                |
| **Cross-table consistency** | Trigger/check constraints          | `activities_sync_trip_id` already does this for `activities.trip_id` vs the day it is on. Phase 2's `expenses` carries both `trip_id` and `activity_id` and needs the same treatment |

### 8.1 Latency is a topology property, not a database one (2026-08-10)

The budget page felt slow enough to raise "should we move off Supabase". Measurement says no, and the numbers are worth keeping because the intuition they overturn is a natural one.

**Query complexity is free. Only the round trip is billed.** Against the cloud project, with connection reuse:

| Query | TTFB |
| --- | --- |
| `trips?select=id&limit=1` | 199ms |
| `expenses` + `users` + `expense_shares`, limit 50 | 188ms |

Two joins came back faster than a bare primary-key scan. Postgres contributes ~0ms of that wait; it is all the trip to Singapore and back. So the lever that pays is reducing the *number* of sequential calls, never the cost of a call.

**The project is already in the nearest region.** `db.<ref>.supabase.co` resolves into AWS `ap-southeast-1`, and a control measurement agrees — TCP connect from the development machine is 140ms to Singapore, 212ms to Tokyo, 476ms to us-east-1. The variance is the tell: pings to the Supabase edge over one eight-packet run ran `56, 68, 81, 100, 112, 97, 284, 60` ms, where a healthy VN→SG link sits at 30–40ms flat. **That is a property of the developer's connection, and no hosting decision reaches it.**

**Which makes the request waterfall mostly an artefact of where the server runs.** The budget page issues five sequential steps: `proxy.ts` verifying the JWT, the page verifying it again, `getTripContext`, `getTripBudget` + activities, and the payment details behind them. On a laptop in Vietnam every one of those five crosses the bad link. With the Next server deployed *beside* the database, the browser crosses it once and the five become local hops.

| | budget page | overview |
| --- | --- | --- |
| `next dev` + cloud | 765–863ms | 654–858ms |
| `next dev` + local stack | 1114–1200ms | 470–484ms |
| `npm run start` + local stack | **292–348ms** | **222–235ms** |

Two readings of that table matter more than the headline:

- **`next dev` is not a measuring instrument.** Dev SSR of the budget page costs ~775ms of CPU against ~170ms for the production build, which is why local came out *slower* than cloud in dev — the render dominated, and eleven Docker containers were competing for the same cores. Any latency claim quoted from `next dev` is describing the compiler.
- **`auth.getUser()` was the largest single item, and it was not network.** It cost ~95ms against a local database that answers ordinary queries in 5–9ms, because it was GoTrue verifying the JWT and reading the auth schema. Two per request — `proxy.ts`, then `lib/auth/session.ts` — was ~190ms of a ~300ms production page. See §8.2.

### 8.2 Verifying the JWT locally (2026-08-10)

`auth.getUser()` is replaced by `auth.getClaims()` in `proxy.ts` and `lib/auth/session.ts`. Measured on the production build against the local stack:

| | before | after |
| --- | --- | --- |
| budget page | 292–348ms | **111–139ms** |
| overview | 222–235ms | **34–57ms** |

**The blocker recorded against this was imaginary, and the mistake is the useful part.** It was written up as needing a dashboard migration to asymmetric signing keys, on the evidence that the anon key decodes as `alg: HS256`. That key is an *API* key; it says nothing about how user access tokens are signed. Both projects were already issuing `alg: ES256` tokens with a `kid` matching a published JWKS — the keys had been there all along and the code was still paying for a network call it did not need. **Check `/auth/v1/.well-known/jwks.json` and a decoded access-token header before accepting any claim about signing algorithms.**

Three mechanics this depends on:

- **The JWKS cache is process-wide.** `GLOBAL_JWKS` in auth-js is a module-level map keyed by storage key, TTL ten minutes. `lib/supabase/server.ts` constructs one client per request on purpose (§5), and that stays correct — the fetch happens once per process, not once per request. An instance-level cache would have made this change a regression against cloud.
- **`getClaims()` still refreshes.** It reads the session first, and `getSession()` compares `expires_at` against `EXPIRY_MARGIN_MS` and calls `_callRefreshToken` when stale. So the proxy's contract — refresh the token, write the cookies onto the response — is unchanged. A verification that skipped the session read would have stopped renewing logins silently and only surfaced an hour into a session.
- **`cache()` still wraps `getUser`.** It cannot dedupe across the proxy boundary, which is why two call sites remain rather than one.

**The security trade.** `getUser()` asked the Auth server, so a deleted or banned account stopped working within milliseconds. A locally verified signature keeps working until the token expires — `jwt_expiry` is 3600, so up to an hour. That is acceptable here for one reason that must be re-checked before it stops being true: **the product has no account-level revocation.** There is no ban, no admin disable, no delete-this-person. Building one means revisiting this decision.

Two things it does *not* affect. Removing somebody from a trip takes effect on their next query regardless, because RLS re-evaluates membership per query rather than trusting anything in the token. And signing out clears the cookie, so the browser loses the token immediately — the window only matters for a token already held elsewhere. TC-A12 / REG-11 covers the sign-out path and passes unchanged.

**The deployment consequence is the load-bearing one.** Hosting is Vercel (§2), and the app must be deployed to a region beside `ap-southeast-1`. Deploying to a US default region turns each of those five hops into a trans-Pacific one for *every* user, which is strictly worse than the current development experience and would be read as the database being slow.

> Feature/phase roadmap and deferred scope live in `01-BRD.md` §4 and `02-PRD.md` §4, not duplicated here.

---

## 9. Key Technical Decisions (log)

| Decision                                       | Choice                                                                                                                                | Why                                                                                                                                                                                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repository structure                           | Monorepo (frontend/ & supabase/)                                                                                                      | Cleaner root directory, better separation of frontend vs DB config                                                                                                                                                                                                        |
| Backend approach                               | Supabase (BaaS) vs custom server                                                                                                      | Solo-dev speed; auth+DB+realtime included                                                                                                                                                                                                                                 |
| Backend, revisited 2026-07-27                  | Keep Supabase                                                                                                                         | Nothing on the roadmap (BRD §4) needs a custom backend: AI drafting, routing, FX and email parsing are all outbound calls or webhooks, and mobile is a Supabase strength. Rewriting auth is weeks of re-solving a solved problem mid-validation                          |
| Authorization stance                           | Server-first, RLS as backstop (§5.0)                                                                                                 | Product rules in policy expressions can't be unit-tested and fail closed and silently. RLS stays on every table for deny-by-default                                                                                                                                       |
| Boundary enforcement                           | `no-restricted-imports` on `@supabase/*`                                                                                          | The server-first model only holds while the client can't reach the database; a lint rule beats remembering (§5.3)                                                                                                                                                        |
| Rendering                                      | Next.js SSR + server actions                                                                                                          | Fast, SEO-friendly share pages, less API glue                                                                                                                                                                                                                             |
| Maps                                           | Mapbox (v1)                                                                                                                           | Best DX; MapLibre is the free fallback                                                                                                                                                                                                                                    |
| Currency                                       | Single per trip (v1)                                                                                                                  | Avoids FX complexity during validation                                                                                                                                                                                                                                    |
| Invitations                                    | Shareable links only (v1)                                                                                                             | Matches group-chat behavior; avoids email-service dependency                                                                                                                                                                                                              |
| Expense participants                           | Signed-up members only (v1)                                                                                                           | Simpler model/settlement; share view covers passive people                                                                                                                                                                                                                |
| Member removal & money                         | Access revoked, financial records preserved                                                                                           | Balances must stay correct; money history is immutable to membership                                                                                                                                                                                                      |
| RLS implementation                             | `SECURITY DEFINER` helpers in `private` schema + trigger guards + RPCs                                                            | Avoids policy recursion; RLS can't restrict columns; privileged flows stay narrow (§5.2)                                                                                                                                                                                 |
| Signup profile creation                        | Trigger on`auth.users`, plus a one-off backfill                                                                                     | Clients can't insert profiles, so there's no INSERT policy on`users`. The backfill (`20260727160000`) covers accounts that predate the trigger                                                                                                                        |
| `create_trip` privilege                      | `SECURITY DEFINER` rather than invoker                                                                                              | Its`trips` insert was refused with 42501 while satisfying the policy. Safe because the function assigns `owner_id` from `auth.uid()` itself, never a parameter                                                                                                      |
| Timeline drag scope, 2026-07-28                | Timed cards change day only; free reordering is the untimed tray                                                                      | `move_activity()` renumbers by `start_time`, and a timed card dropped at an arbitrary slot would re-sort and snap back on the next read. Restricting the gesture is honest; clearing `start_time` on drop would mutate data nobody asked to change                  |
| `move_activity` privilege, 2026-07-28        | Stays`SECURITY INVOKER`, but stops calling `private.*`                                                                            | Its cross-trip guard called`private.day_trip_id()`, which fails with 42501 for `authenticated`: a policy expression may call into `private`, a function body invoked directly may not. Reading `trip_id` from `days` fixes it without dropping the RLS backstop |
| `package-lock.json` regeneration, 2026-07-29 | Delete`node_modules` and the lockfile and reinstall clean whenever a dependency changes, then verify with `npm ci` before pushing | `npm install` on Windows tolerated an inconsistent optional-dependency tree that `npm ci` on CI's Linux runner refused outright. A full reinstall plus a local `npm ci` dry run is what actually matches what CI will do                                            |
| Unscheduled pool, 2026-07-29                   | `activities.day_id` becomes nullable and the row carries its own `trip_id`                                                       | Capturing an idea should not require picking a date first — that is the order people actually plan in. The alternative, a hidden sentinel Day per trip, needed no migration but would have been a lie in the schema that every later query had to know about. `trip_id` on the row is what lets RLS still scope a pool activity with no day to reach through |
| Activity end time, 2026-07-29                  | `end_time TIME` nullable, with `end_time < start_time` meaning the next morning                                                | People say "from 9 to 11:30", so store what they say. Nullable because "19:00 dinner" with no end is a complete answer, not a missing one. `duration_minutes` would have dodged the overnight ambiguity but stored one thing and displayed another; the sleeper-bus case is real enough on this product to just define the wraparound and implement it once (`lib/timeline/time.ts`) |
| Setting the time, 2026-07-29                   | A chip on the card opening native time inputs — **not** a calendar grid, and **not** inferred from where a card is dropped     | On a 390px phone a 16-hour grid gives ~37px an hour, so 15-minute precision needs a ~9px target; the OS wheel picker behind `<input type="time">` gets it right for free, matching the reasoning already recorded for `SelectInput`. Inferring a time from the drop position would also break the 2026-07-28 rule above: dragging moves a card between containers, it never edits the clock |
| Clash handling, 2026-07-29                     | Warn, never block                                                                                                                     | A group legitimately splits up — two things at once is a plan, not a mistake. Same stance as `trip_days_at_risk`: say what is at stake and let the organizer decide                                                                                                              |
| Prep list placement, 2026-07-29 *(proposed)*   | A third concept `trip_tasks` on the timeline — not rows in `expenses`, not activities in the pool                                | The budget computes `balance = paid − owed` over money that has moved; a prep item has no payer and a guessed amount, so it would arrive as either a broken balance or an `is_planned` flag every calculation has to filter out. Half of these items involve no money at all. Against the pool: ideas get *scheduled* and climb onto a day, tasks get *done* and never climb — same panel area, no drag grip, and no convert control, so the difference is visible rather than explained |
| Member labels vs roles, 2026-07-29 *(proposed)* | Free-text `TEXT[]` decoration; permissions stay owner/editor/viewer                                                                 | The ask ("Team Building Planner", "Food") is about telling the group who is looking after what, not about access. User-defined *permissions* would turn every server action from a comparison against three constants into a capability lookup, against a model built deliberately around three (§5.0). Labels cost one column and need no change to `guard_trip_member_update()`, which only fires on `role`/`user_id`/`trip_id`. The one requirement is that the UI never renders them like the permission role |
| Overview is a read model, 2026-07-29 | Derive the recent list from `created_at`/`created_by`; no `trip_events` table                                                     | A summary tab that restates the other tabs is the deadest screen in an app. What earns it a place is time, people and change — and a countdown plus "who added what" already gets most of that from Phase 1 columns, for no schema. The honest cost is that a derived feed shows additions and joins but never deletions or status changes, so the UI must not present itself as a full history. An event table is the upgrade *if people are observed reading the feed*, not because it is more correct |
| Overview absorbs Members, 2026-07-29 | Nav becomes Overview · Timeline · Map · Budget; Members demotes to a management screen                                            | Members is a top-level tab most people open twice — once to invite, once to see who is coming — while the glanceable half of it (faces, attendance) is exactly what Overview needs. Merging keeps the bottom bar at four on a 390px phone, where a fifth tab leaves ~78px each, and reuses `/trips/[tripId]`, which is currently a bare redirect. The cost is that an organizer's most-used setup screen sits one level deeper, paid back with an Invite action on Overview |
| Metrics                                        | SQL over own tables (v1)                                                                                                              | Validation-scale; no analytics integration yet                                                                                                                                                                                                                            |
| Backend, revisited again 2026-08-10 | Keep Supabase; develop against the local stack | "Supabase is too slow, even running SQL is slow" was measured and is not what is happening. A two-join query returns *faster* than a bare `select id limit 1` (188ms vs 199ms) — Postgres contributes ~0ms and the whole wait is one round trip to a project that is already in the nearest region. Moving to self-hosted Postgres or a custom backend buys nothing: it still has to live somewhere, and in `ap-southeast-1` it would be identical. The one thing a rewrite would buy — collapsing five sequential calls into one — is a `SECURITY DEFINER` RPC on the existing database (§8.1) |
| Local-first development, 2026-08-10 | `frontend/.env.local` points at `supabase start`; `.env.cloud` holds the cloud values | The development machine reaches Singapore in ~140ms with pings swinging to 284ms, and every one of the budget page's five sequential steps crosses that link. Locally the same round trip is 5–9ms. Production build against local: 292–348ms for the budget page. It also removes the cloud's ~2-confirmations-per-hour email limit from account seeding, and lifts the Playwright worker cap from 2 to 4 (95 passed, 0 failed, 5.4 min). CI is unchanged and still runs against cloud, which is what keeps the cloud path tested |
| JWT verified locally, 2026-08-10 | `auth.getClaims()` replaces `auth.getUser()` in `proxy.ts` and `lib/auth/session.ts` | `getUser()` asked GoTrue on every call and cost ~95ms even against a local database, twice per request. `getClaims()` checks the signature against a JWKS cached process-wide: budget page 292–348ms → 111–139ms, overview 222–235ms → 34–57ms. The cost is that a revoked account stays valid until its token expires (up to an hour), which is acceptable only while the product has no account-level revocation — see §8.2 before building a ban or delete-account feature. Trip removal is unaffected; RLS re-evaluates membership per query |
| Table privileges are schema, 2026-08-10 | `20260810090000_explicit_table_grants.sql` | The app had always relied on a Supabase platform default that no migration stated, and that CLI 2.109.1 has since hardened — so the same migrations produced a working cloud database and a 401-on-everything local one. `supabase db diff` reported no changes across the gap, because it compares schema objects and not role privileges. The real cost was that the cloud project could not be rebuilt from this repo (§5.4) |

---

## 10. Use Case → Implementation Map

Where each use case from **BRD §6** actually lives. Routes are under `frontend/app/`; mutations are server actions in `app/actions/`. "Guard" is the rule that must hold in Postgres — RLS policy, trigger, or `SECURITY DEFINER` RPC (§5.2).

| UC                         | Route / entry point         | Mutation                                | Tables touched                        | Guard                                                                                                                             |
| -------------------------- | --------------------------- | --------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| UC-01 Sign up              | `(auth)/signup`           | Supabase Auth                           | `auth.users` → `users`           | `handle_new_user()` trigger creates the profile                                                                                 |
| UC-02 Log in/out           | `(auth)/login`            | Supabase Auth                           | —                                    | middleware redirects unauthenticated private routes                                                                               |
| UC-03 Dashboard            | `dashboard/`              | read                                    | `trips`, `trip_members`           | SELECT via`private.is_trip_member`                                                                                              |
| UC-04 Create trip          | `dashboard/` → form      | `createTrip` → `create_trip` RPC   | `trips`, `trip_members`, `days` | insert trip + owner membership + one day per date, one transaction                                                                |
| UC-05 Edit trip            | `trips/[tripId]/settings` | `updateTrip` → `update_trip` RPC   | `trips`, `days`                   | `private.is_trip_owner`; date change reconciles `days`, and dropping a planned day needs confirmation (`trip_days_at_risk`) |
| UC-06 Delete trip          | `trips/[tripId]/settings` | `deleteTrip`                          | `trips` (cascades)                  | owner-only; FK`ON DELETE CASCADE`                                                                                               |
| UC-07 Invite link          | `trips/[tripId]/members`  | `createInvite`                        | `trip_invites`                      | owner-only insert; table is owner-readable only                                                                                   |
| UC-08 Join by link         | `join/[token]`            | RPC`join_trip_by_invite`              | `trip_invites`, `trip_members`    | `SECURITY DEFINER`; validates not revoked/expired; idempotent                                                                   |
| UC-09 Revoke invite        | `trips/[tripId]/members`  | `revokeInvite`                        | `trip_invites`                      | owner-only; sets`revoked_at`                                                                                                    |
| UC-10 Change role          | `trips/[tripId]/members`  | `updateMemberRole`                    | `trip_members`                      | owner-only;`trip_members_guard` blocks self-escalation                                                                          |
| UC-11 Remove member        | `trips/[tripId]/members`  | `removeMember`                        | `trip_members`                      | owner-only;**no cascade into `expenses`/`expense_shares`**                                                              |
| UC-12 Attendance           | `trips/[tripId]/members`  | `setAttendance`                       | `trip_members`                      | self-row update; guard allows`attendance`, blocks `role`                                                                      |
| UC-13 Leave trip           | `trips/[tripId]/members`  | `leaveTrip`                           | `trip_members`                      | delete own row; rejected if`role = owner`                                                                                       |
| UC-14 View timeline        | `trips/[tripId]/timeline` | read                                    | `days`, `activities`, `places`  | member SELECT on`activities.trip_id`                                                                                          |
| UC-15 Add activity         | timeline                    | `createActivity`                      | `activities`                        | member in RLS; owner/editor in the action (§5.0). A missing`dayId` puts it in the unscheduled pool                            |
| UC-16 Edit/delete activity | timeline                    | `updateActivity` / `deleteActivity` | `activities`                        | editor+; delete cascades votes/comments, nulls`expenses.activity_id`                                                            |
| UC-17 Activity status      | timeline                    | `setActivityStatus`                   | `activities`                        | editor+                                                                                                                           |
| UC-18 Reorder / move       | timeline (drag)             | `moveActivity`                        | `activities`                        | editor+; updates`day_id` + `sort_order`. A null `p_to_day_id` returns the card to the pool                                 |
| UC-18b Schedule an activity | timeline (time chip)       | `setActivityTime`                     | `activities`                        | editor+; writes`start_time`/`end_time` only. Clearing the start clears the end, per the CHECK constraint                     |
| UC-19 Add place            | `trips/[tripId]/map`      | `createPlace`                         | `places`                            | editor+; geocode client-side (Mapbox)                                                                                             |
| UC-20 Link place           | timeline / map              | `linkActivityPlace`                   | `activities.place_id`               | editor+; place must belong to the same trip                                                                                       |
| UC-21 Browse map           | `trips/[tripId]/map`      | read                                    | `places`, `activities`            | member SELECT                                                                                                                     |
| UC-22 Log expense          | `trips/[tripId]/budget`   | `createExpense`                       | `expenses`, `expense_shares`      | member-wide INSERT (viewers included); shares computed server-side                                                                |
| UC-23 Split subset/custom  | budget form                 | `createExpense`                       | `expense_shares`                    | server validates shares sum to`amount`                                                                                          |
| UC-24 Edit/delete expense  | budget                      | `updateExpense` / `deleteExpense`   | `expenses`, `expense_shares`      | `payer_id = auth.uid()` OR owner; shares recomputed                                                                             |
| UC-25 Balance              | `trips/[tripId]/budget`   | read + compute                          | `expenses`, `expense_shares`      | `lib/settlement.ts`: balance = paid − owed                                                                                     |
| UC-26 Settlement           | `trips/[tripId]/budget`   | compute                                 | —                                    | `lib/settlement.ts` greedy simplification (§6.3)                                                                               |
| UC-27 Vote                 | timeline / activity         | `toggleVote`                          | `votes`                             | member; unique`(activity_id, user_id)`                                                                                          |
| UC-28 Comment              | activity                    | `addComment` / `deleteComment`      | `comments`                          | member insert; delete = author or owner                                                                                           |
| UC-29 Publish share        | `trips/[tripId]/settings` | `setPublicShare`                      | `trips.is_public`, `public_slug`  | owner-only; slug is random and unguessable                                                                                        |
| UC-30 Public page          | `share/[slug]`            | read (anon)                             | sanitized projection                  | `SECURITY DEFINER` view/RPC keyed on slug; base tables stay members-only                                                        |
| UC-31 Realtime             | all trip views              | subscribe                               | change feed per trip                  | Realtime respects RLS — subscribers only receive rows they may read                                                              |

**Two rules this table encodes** — worth remembering when adding anything new:

1. **Validation happens server-side.** Client forms may pre-validate for UX, but split sums, role checks, and ownership are decided in the server action or in Postgres.
2. **Every new table gets RLS + policies in the same migration** as the table (§5.2). No exceptions.

---

## 11. Current State

What exists in the database right now (Phase 1 spine: trips, members, invites, days, activity timeline). Live pass/fail status per test case lives in `05-Test-Plan.md`, mirrored in the `CLAUDE.md` status line; this section only tracks what's structurally in place.

| Item       | State                                                                                                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Migrations | Twenty,`supabase/migrations/20260727094000` through `20260810090000`. Eleven tables — the six core ones (`users`, `trips`, `trip_members`, `trip_invites`, `days`, `activities`) plus Phase 2's `expenses`, `expense_shares`, `fund_contributions`, `settlements`, `payment_details` |
| Privileges | `anon`, `authenticated`, `service_role` hold SELECT/INSERT/UPDATE/DELETE on every `public` table, stated explicitly by `20260810090000` and no longer inherited from a platform default (§5.4). RLS is the gate on top. `private` is granted to nobody |
| RLS        | Enabled on all six tables, membership-scoped (§5.0); helpers in`private`: `is_trip_member`, `is_trip_owner`, `shares_trip_with`                            |
| Triggers   | `handle_new_user()` on `auth.users`; `trip_members_guard` against self-role-escalation; `activities_sync_trip_id` keeping an activity's `trip_id` true to its day |
| RPCs       | `join_trip_by_invite`, `create_trip`, `update_trip`, `trip_days_at_risk`, `move_activity` (nullable`p_to_day_id`), `preview_invite`. Revoked from `anon`, granted to `authenticated`         |
| Frontend   | Auth, dashboard, trips, timeline, members and invites all wired to Postgres; no mock layer remains                                                                                   |

**Three RPCs are `SECURITY DEFINER`:** `join_trip_by_invite` and `preview_invite`, because an invite holder isn't a member yet and has no RLS read path to the trip; and `create_trip`, for the reason in §9's `create_trip` privilege row. The rest are `SECURITY INVOKER`: they exist for atomicity, not privilege, and RLS still applies inside them. Each hard-codes the identity it acts for (`auth.uid()`), never taking it from a parameter. That's what keeps a definer function from becoming a way to act as someone else, and it's the bar any future one has to clear.

Not built yet: places, votes, comments. Those tables don't exist; check `supabase/migrations/` before assuming otherwise. Expenses and the rest of the Phase 2 money tables landed between `20260804090000` and `20260808090000`.

---

*This is a living document. Update the decision log (§9) as choices are revisited, §10 when a route or action lands, and §11 as the schema and RPC inventory changes.*
