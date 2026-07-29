# Supabase Guide

### GoGoTravel — Setup, Daily Workflow & Team Conventions

|                    |                    |
| ------------------ | ------------------ |
| **Document** | Developer Guide    |
| **Product**  | GoGoTravel         |
| **Version**  | 0.2                |
| **Related**  | 03-Architecture.md |

> **What this doc is:** how to get Supabase running, how schema stays in sync, and what to run day to day. Not a design doc — see `03-Architecture.md` for *why* Supabase and the data model, and its §10 for which tables each use case touches.

### Where things run

```mermaid
flowchart LR
    Dev["Your machine<br/>frontend/ npm run dev"] -->|"NEXT_PUBLIC_SUPABASE_URL<br/>+ anon key"| Cloud["Supabase Cloud<br/>Postgres · Auth · Realtime · Storage"]
    Dev -.->|"optional sandbox"| Local["Local stack (Docker)<br/>supabase start"]
    Repo["supabase/migrations/*.sql"] -->|"supabase db push"| Cloud
    Repo -.->|"supabase db reset"| Local
    Cloud -->|"gen types"| Types["frontend/types/database.ts"]
```

**Phase 1 status:** the spine (schema, RLS, `join_trip_by_invite`) landed in `supabase/migrations/20260727094000_phase1_spine.sql`, and ten migrations have followed it — through `20260729160000`. The frontend is fully wired: `lib/supabase/` holds the only clients, and every write goes through `app/actions/` (Architecture §5.0). Run `supabase migration list --linked` rather than trusting this paragraph; `03-Architecture.md` §11 keeps the structural inventory.

---

## 1. One-time setup

| Step | Command / action | Needed for |
|---|---|---|
| 1.1 | `npm install -g supabase` | everything |
| 1.2 | `supabase login` then `supabase link --project-ref <ref>` (from `supabase/`) | pushing migrations |
| 1.3 | Create `frontend/.env.local` with URL + anon key | running the app |
| 1.4 | Install Docker + `supabase start` | **optional** local sandbox only |

### 1.1 Install prerequisites

- **Supabase CLI**: `npm install -g supabase`
- **Docker Desktop** — *only* for the optional local sandbox (§1.4). The default cloud-only workflow does not need it. [docs.docker.com/desktop](https://docs.docker.com/desktop)

### 1.2 Log in and link the project

The project already exists on Supabase Cloud and this repo is configured with `project_id = "gogotravel"` in `supabase/config.toml`. From `supabase/`:

```
supabase login
supabase link --project-ref <project-ref>
```

The project ref is in the dashboard URL (`supabase.com/dashboard/project/<project-ref>`) or under Settings → General.

### 1.3 Get your env vars

From the dashboard: **Settings → API**.

| Variable | Where it goes | Value | Safe in the browser? |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `frontend/.env.local` | Project URL | Yes |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `frontend/.env.local` | `anon` public key | Yes — RLS still applies |
| `service_role` key | Nowhere in this repo | — | **Never** — it bypasses RLS entirely |

```
NEXT_PUBLIC_SUPABASE_URL=<project-url>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
```

`.env.local` is gitignored — never commit it.

### 1.4 (Optional) Local dev database

```mermaid
flowchart TD
    Q1{"Working solo on<br/>throwaway test data?"} -->|Yes| C["Cloud only — the default.<br/>No Docker, no supabase start."]
    Q1 -->|No| Q2{"Multiple devs, or a risky<br/>migration, or real user data?"}
    Q2 -->|Yes| L["Local stack:<br/>supabase start + db reset,<br/>point .env.local at it"]
    Q2 -->|No| C
```

If `frontend/.env.local` points at the cloud project (the default), `npm run dev` talks straight to it. When you do want the sandbox, from `supabase/`:

```
supabase start      # first run downloads Docker images
supabase db reset   # wipe local DB, replay all migrations + seed.sql
```

Then swap `.env.local` for the local API URL/anon key printed by `supabase start` (and swap back to use the cloud DB again).

---

## 2. Daily workflow

**The normal case — cloud project, no local stack:**

```
cd frontend
npm run dev             # uses frontend/.env.local
```

**Only if you're using a local stack (§1.4):**

```
cd supabase
supabase start
supabase db reset       # if you pulled new migrations
cd ../frontend
npm run dev
```

### Making a schema change

```mermaid
flowchart TD
    A["supabase migration new {name}"] --> B["Write SQL:<br/>table + indexes + RLS policies"]
    B --> C{"Running a local stack?"}
    C -->|Yes| D["supabase db reset<br/>(test locally first)"]
    C -->|No| E["Re-read the SQL carefully"]
    D --> F["supabase db push"]
    E --> F
    F --> G["supabase gen types typescript --linked<br/>into frontend/types/database.ts"]
    G --> H["Commit migration + types + frontend code together"]
```

| # | Step | Command | Why |
|---|---|---|---|
| 1 | Scaffold | `supabase migration new <short_description>` | Creates `supabase/migrations/<timestamp>_<name>.sql` |
| 2 | Write SQL | — | Table **and** its RLS policies in the same file (Arch §5.2) |
| 3 | *(Optional)* test | `supabase db reset` | Local stack only |
| 4 | Apply to cloud | `supabase db push` | Applies only unseen migrations, in order |
| 5 | Regenerate types | `supabase gen types typescript --linked > ../frontend/types/database.ts` | Keeps queries compile-time-checked |
| 6 | Commit | `git add` migration + types + code | One reviewable unit |

> Never hand-edit an already-pushed migration — add a new one, even for small fixes.

**Stop the local stack when done (optional):** `supabase stop`

---

## 3. Team conventions

| Convention | Why it matters |
|---|---|
| **Migrations are the source of truth for schema** | Dashboard table-editor changes aren't in git and won't reach other environments. If you experiment there, capture it as a migration afterwards. |
| **One migration per logical change** | Easier to review and to bisect when something breaks. |
| **Pushed migrations are immutable** | Others have applied them; fix forward with a new `ALTER TABLE ...`. |
| **Local stack = your sandbox, when you need one** | Solo, cloud-only is the default (§1.4). Once there's a second dev — or data you'd mind losing — move day-to-day work local and treat the cloud project as staging. |
| **`.env.local` is per-person, never committed** | If the shared keys change, tell the team rather than assuming they'll notice. |
| **Onboarding a new dev** | (a) invite to the Supabase project, (b) CLI installed, (c) `supabase link`, (d) their own `.env.local`. Schema and RLS come free from the committed migrations. |

---

## 3.1 Checklist: adding a table

Copy this into every migration that creates a table — it's the short form of Architecture §5.2.

| # | Step | Snippet / reference |
|---|---|---|
| 1 | Table with FKs to `trips` (and/or `days`, `activities`) | `references trips(id) on delete cascade` |
| 2 | Indexes on those FKs | `create index on <t> (trip_id);` |
| 3 | Enable RLS | `alter table <t> enable row level security;` |
| 4 | SELECT policy | `using (private.is_trip_member(trip_id))` |
| 5 | INSERT / UPDATE / DELETE policies, each with `with check` | `private.is_trip_member(trip_id)` — membership only; role rules go in the server action (Arch §5.0) |
| 6 | Column-level or self-escalation rules: trigger guard | pattern of `trip_members_guard` |
| 7 | Elevated flows: `SECURITY DEFINER` function in `private` | pattern of `join_trip_by_invite` |
| 8 | Push, then regenerate types | §2 steps 4–5 |
| 9 | Role test: owner can, editor can or cannot, viewer cannot | PRD §7 Definition of Done |

---

## 4. Useful commands reference

| Command                               | What it does                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `supabase start`                    | Boot local Postgres/Auth/Realtime/Storage stack (Docker)                                                      |
| `supabase stop`                     | Stop local stack                                                                                              |
| `supabase db reset`                 | Wipe local DB, replay all migrations + seed                                                                   |
| `supabase migration new <name>`     | Scaffold a new empty migration file                                                                           |
| `supabase db push`                  | Apply pending local migrations to the linked cloud project                                                    |
| `supabase db pull`                  | Pull remote schema changes into a new local migration (rare — only if someone changed the cloud DB directly) |
| `supabase link --project-ref <ref>` | Connect this repo to a specific cloud project                                                                 |
| `supabase status`                   | Show local stack URLs/keys (API URL, anon key, Studio URL, etc.)                                              |
| `supabase gen types typescript --linked` | Regenerate TypeScript types from the linked cloud schema                                                 |

Local Supabase Studio (a dashboard for your local DB) is at the URL printed by `supabase start` / `supabase status`, typically `http://localhost:54323`.

---

## 5. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Query returns `[]` but rows exist in Studio | RLS is doing its job — you're not a member of that trip | Check `trip_members` for your user; test with the right account |
| `infinite recursion detected in policy` | A policy queries its own table | Move the check into a `SECURITY DEFINER` helper in `private` (Arch §5.2) |
| `permission denied for table ...` | RLS enabled but no matching policy | Add the missing policy in a new migration |
| TypeScript errors after a schema change | Types not regenerated | §2 step 5 |
| `db push` says nothing to apply, but the cloud looks stale | Not linked, or wrong project ref | `supabase link --project-ref <ref>`, then `supabase migration list` |
| Local stack won't start | Docker not running, or ports in use | Start Docker Desktop; `supabase stop` then `supabase start` |
| Auth works locally but not deployed | Env vars missing on Vercel | Add both `NEXT_PUBLIC_*` vars in the Vercel project settings |

---

*If a step here stops matching reality (CLI flags change, project renamed), update this doc — it's meant to stay accurate, not historical.*
