# Architecture Document
### GoGoTravel — Technical Design

| | |
|---|---|
| **Document** | Architecture / Technical Design Document |
| **Product** | GoGoTravel |
| **Version** | 0.2 |
| **Last updated** | 2026-07-27 |
| **Status** | Approved for build (v1) |
| **Related** | 01-BRD.md · 02-PRD.md |

> **What this doc is:** the *how* — technology choices, data model, system components, and key flows that realize the features in the PRD. Decisions here are optimized for a solo developer shipping a lean, real, validation-stage product.

---

## 1. Architectural Goals

1. **Ship fast** — minimize backend boilerplate; one person should build the whole thing.
2. **Realtime-friendly** — group collaboration should feel live.
3. **Cheap at low scale** — run on free tiers during validation.
4. **Simple to reason about** — a small, coherent data model shared across four views.
5. **Room to grow** — nothing here blocks later phases (map, AI, mobile).

---

## 2. Technology Stack

| Layer | Choice | Rationale |
|---|---|---|
| **Frontend framework** | Next.js (App Router) + TypeScript | UI + API in one codebase; great DX; easy deploy |
| **UI / styling** | Tailwind CSS + shadcn/ui | Clean, fast, looks good without a designer |
| **Backend** | Next.js API routes / server actions | Co-located with frontend; no separate service to run |
| **Database** | PostgreSQL (via Supabase) | Relational fit for the data model; robust |
| **Auth** | Supabase Auth | Email + Google login out of the box |
| **Realtime** | Supabase Realtime | Live updates via Postgres change subscriptions |
| **Authorization** | Postgres Row-Level Security (RLS) | Enforce "members-only" access at the DB layer |
| **Maps** | Mapbox GL JS (or MapLibre + a geocoder) | Pins, geocoding; generous free tier |
| **Hosting** | Vercel | Push-to-deploy; free tier fits validation |
| **File storage** | Supabase Storage | Cover images, avatars |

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

## 5. Authorization Model (Row-Level Security)

Access is enforced in Postgres, not just the UI:

- A row in `TRIP`, `DAY`, `ACTIVITY`, `PLACE`, `EXPENSE`, etc. is readable/writable only if the requesting user has a matching `TRIP_MEMBER` row for that trip.
- **Role checks** in RLS policies gate writes: only `owner`/`editor` may modify itinerary; only `owner` may manage members, invites, or delete the trip. One deliberate exception per the PRD (§2): **viewers may insert expenses** they paid — Phase 2's expense policies must allow member-wide INSERT, not just owner/editor.
- **Public share** is the one exception to members-only reads: if `trip.is_public = true`, a read-only projection is exposed via `public_slug` **without** authentication. This is implemented in Phase 4 as a **separate sanitized projection** (`SECURITY DEFINER` view or RPC keyed on the slug) that excludes member PII and (optionally) budget detail. The base-table policies stay members-only — anon users never select raw rows.

> Enforcing at the DB layer means a bug in the UI can't leak another group's trip.

### 5.1 Implementation pattern (established in Phase 1)

These conventions exist because of real Postgres/Supabase pitfalls — follow them for every new table:

- **RLS helpers are `SECURITY DEFINER` functions in a `private` schema** (`private.is_trip_member`, `private.has_trip_role`, `private.is_trip_owner`, `private.day_trip_id`). A policy that subqueries its own table (e.g. `trip_members` policy reading `trip_members`) causes Postgres's *"infinite recursion detected in policy"* error; definer functions bypass RLS and break the cycle. They live in `private` so PostgREST doesn't expose them as RPC endpoints.
- **RLS can't restrict columns**, so row-level UPDATE grants get trigger guards where needed: the `trip_members_guard` trigger lets members update their own `attendance` while blocking them from escalating their own `role`.
- **Profile rows are created by trigger, not by clients**: `handle_new_user()` on `auth.users` inserts the `users` row at signup. There is deliberately no INSERT policy on `users`.
- **Privileged flows are `SECURITY DEFINER` RPCs**, not permissive policies: `join_trip_by_invite(token)` validates the invite and inserts the membership, so `trip_invites` stays owner-only readable.
- **Every write policy has an explicit `WITH CHECK`**, and every new table enables RLS + policies in the same migration as the table itself.
- **Money survives membership changes**: `expense`/`expense_share` rows reference `users` (not `trip_members`), so removing a member revokes access but preserves the group's balances (PRD F6).

---

## 6. Key Flows

### 6.1 Create trip & generate days
1. Organizer submits trip form (server action).
2. Insert `TRIP` + `TRIP_MEMBER` (owner).
3. Server generates one `DAY` per date in `[start_date, end_date]`.
4. Redirect to trip timeline.

### 6.1b Invite & join (link-only in v1)
1. Owner generates an invite link (insert `TRIP_INVITE` with role `editor` or `viewer`); the app renders it as `/join/<token>`.
2. Owner pastes the link into the group chat.
3. Recipient opens it; if signed out, they sign up/log in first (the token survives the auth redirect).
4. The app calls the `join_trip_by_invite(token)` RPC, which validates the invite (not revoked/expired) and inserts the `TRIP_MEMBER` row with the invite's role. Already-members are a no-op.
5. Recipient lands on the trip timeline. Revoking the link stops future joins but never removes existing members.

### 6.2 Realtime edit
1. Member A adds an `ACTIVITY` (insert).
2. Supabase Realtime broadcasts the change on the trip's channel.
3. Members B/C, subscribed to that trip, receive it and update their UI — no refresh.

### 6.3 Expense split & settlement
1. Member logs an `EXPENSE` with `payer_id`, `amount`, `split_type`.
2. Server creates `EXPENSE_SHARE` rows (equal → amount / n; custom → provided, must sum to the amount; subset → among selected). Equal splits round to the cent, with remainder cents distributed one each to the earliest-joined participants — shares always sum exactly to the expense amount.
3. **Balance** per user = Σ(paid) − Σ(their shares).
4. **Settlement**: run a greedy debt-simplification over balances to produce the minimal "X pays Y $Z" list.

```mermaid
sequenceDiagram
    participant M as Member
    participant S as Server Action
    participant DB as Postgres
    M->>S: Add expense (amount, payer, split)
    S->>DB: INSERT expense + expense_shares
    DB-->>S: ok
    S->>DB: SELECT paid & shares per member
    S->>S: Compute balances + greedy settlement
    S-->>M: Balances + "who owes whom"
```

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

---

## 8. Build Phases (technical)

| Phase | Delivers | Features |
|---|---|---|
| **0. Setup** | Repo, Next.js, Supabase project, auth, deploy pipeline | F1 |
| **1. Spine** | Trips, members, invite links, days, timeline w/ activities | F2, F3, F4 |
| **2. Money** | Expenses, splitting, balances, settlement | F6 |
| **3. Map** | Places, pins, activity↔place linking | F5 |
| **4. Group loop** | Voting, comments, public share view, realtime polish | F7, F8, F9 |

> Ship Phase 1 to real testers before building Phase 2. Realtime (F9) comes largely free with Supabase and can be layered in early.

---

## 9. Non-Functional / Cross-Cutting

- **Security:** RLS on every table; public view is a sanitized projection; no secrets in client bundle.
- **Performance:** server-render trip views; paginate/limit large lists; index FKs (`trip_id`, `day_id`).
- **Mobile-first:** Tailwind responsive; the share view is optimized for phones.
- **Observability (light):** Vercel + Supabase dashboards are enough at validation scale.
- **Metrics:** BRD success metrics are plain SQL over our own tables; a `last_seen_at` on membership covers return visits. No analytics tool in v1.
- **Data integrity:** foreign keys with cascade deletes (deleting a trip removes its days/activities/expenses). Exception: removing a *member* does not cascade into money — expenses/shares reference `users` and survive so balances stay correct. When Phase 2 adds `expenses` with both `trip_id` and `activity_id`, enforce consistency (the activity must belong to the same trip) with a trigger or check.

---

## 10. Future / Deferred (post-validation)

- AI itinerary drafting ("3 days in Kyoto, food + temples, $800").
- Auto travel-time between places & feasibility warnings.
- Multi-currency with live FX.
- Booking/email-parsing integrations (TripIt-style).
- Native mobile apps or PWA offline mode.
- In-app settlement/payments.

---

## 11. Key Technical Decisions (log)

| Decision | Choice | Why |
|---|---|---|
| Repository structure | Monorepo (frontend/ & supabase/) | Cleaner root directory, better separation of frontend vs DB config |
| Backend approach | Supabase (BaaS) vs custom server | Solo-dev speed; auth+DB+realtime included |
| Authorization | Postgres RLS | Security at the data layer, not just UI |
| Rendering | Next.js SSR + server actions | Fast, SEO-friendly share pages, less API glue |
| Maps | Mapbox (v1) | Best DX; MapLibre is the free fallback |
| Currency | Single per trip (v1) | Avoids FX complexity during validation |
| Invitations | Shareable links only (v1) | Matches group-chat behavior; avoids email-service dependency |
| Expense participants | Signed-up members only (v1) | Simpler model/settlement; share view covers passive people |
| Member removal & money | Access revoked, financial records preserved | Balances must stay correct; money history is immutable to membership |
| RLS implementation | `SECURITY DEFINER` helpers in `private` schema + trigger guards + RPCs | Avoids policy recursion; RLS can't restrict columns; privileged flows stay narrow (§5.1) |
| Signup profile creation | Trigger on `auth.users` | Clients can't insert profiles; no INSERT policy needed on `users` |
| Metrics | SQL over own tables (v1) | Validation-scale; no analytics integration yet |

---

*This is a living document. Update the decision log (§11) as choices are revisited.*
