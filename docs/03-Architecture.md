# Architecture Document
### GoGoTravel — Technical Design

| | |
|---|---|
| **Document** | Architecture / Technical Design Document |
| **Product** | GoGoTravel |
| **Version** | 0.1 (Draft — Brainstorm stage) |
| **Last updated** | 2026-07-23 |
| **Status** | Draft for review |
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
- **Role checks** in RLS policies gate writes: only `owner`/`editor` may modify itinerary; only `owner` may manage members or delete the trip.
- **Public share** is the one exception: if `trip.is_public = true`, a read-only projection is exposed via `public_slug` **without** authentication — but it excludes member PII and (optionally) budget detail.

> Enforcing at the DB layer means a bug in the UI can't leak another group's trip.

---

## 6. Key Flows

### 6.1 Create trip & generate days
1. Organizer submits trip form (server action).
2. Insert `TRIP` + `TRIP_MEMBER` (owner).
3. Server generates one `DAY` per date in `[start_date, end_date]`.
4. Redirect to trip timeline.

### 6.2 Realtime edit
1. Member A adds an `ACTIVITY` (insert).
2. Supabase Realtime broadcasts the change on the trip's channel.
3. Members B/C, subscribed to that trip, receive it and update their UI — no refresh.

### 6.3 Expense split & settlement
1. Member logs an `EXPENSE` with `payer_id`, `amount`, `split_type`.
2. Server creates `EXPENSE_SHARE` rows (equal → amount / n; custom → provided; subset → among selected).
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

```
gogotravel/
├─ docs/                      # BRD, PRD, Architecture (this folder)
├─ app/
│  ├─ (auth)/                 # login, signup
│  ├─ dashboard/              # user's trips
│  ├─ trips/[tripId]/
│  │  ├─ timeline/            # F4
│  │  ├─ map/                 # F5
│  │  ├─ budget/              # F6
│  │  └─ members/             # F3
│  ├─ share/[slug]/           # F8 public read-only view
│  └─ api/ or actions/        # server actions
├─ components/                # UI (shadcn-based)
├─ lib/
│  ├─ supabase/               # client + server helpers
│  ├─ auth/
│  └─ settlement.ts           # debt-simplification logic
├─ supabase/
│  ├─ migrations/             # SQL schema + RLS policies
│  └─ seed.sql
└─ types/                     # shared TypeScript types
```

---

## 8. Build Phases (technical)

| Phase | Delivers | Features |
|---|---|---|
| **0. Setup** | Repo, Next.js, Supabase project, auth, deploy pipeline | F1 |
| **1. Spine** | Trips, members, days, timeline w/ activities | F2, F3, F4 |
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
- **Data integrity:** foreign keys with cascade deletes (deleting a trip removes its days/activities/expenses).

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
| Backend approach | Supabase (BaaS) vs custom server | Solo-dev speed; auth+DB+realtime included |
| Authorization | Postgres RLS | Security at the data layer, not just UI |
| Rendering | Next.js SSR + server actions | Fast, SEO-friendly share pages, less API glue |
| Maps | Mapbox (v1) | Best DX; MapLibre is the free fallback |
| Currency | Single per trip (v1) | Avoids FX complexity during validation |

---

*This is a living document. Update the decision log (§11) as choices are revisited.*
