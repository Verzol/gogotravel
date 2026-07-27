# Supabase Guide

### GoGoTravel — Setup, Daily Workflow & Team Conventions

|                    |                    |
| ------------------ | ------------------ |
| **Document** | Developer Guide    |
| **Product**  | GoGoTravel         |
| **Related**  | 03-Architecture.md |

> **What this doc is:** how to get Supabase running on your machine, how the team stays in sync on schema, and what to run day to day. Not a design doc — see `03-Architecture.md` for *why* Supabase and the data model.

---

## 1. One-time setup

### 1.1 Install prerequisites

- **Supabase CLI**:
  ```
  npm install -g supabase
  ```
- **Docker Desktop** — *only* if you want the optional local sandbox stack (§1.4). The default cloud-only workflow does not need Docker. [docs.docker.com/desktop](https://docs.docker.com/desktop)

### 1.2 Log in and link the project

The project already exists on Supabase Cloud and this repo is configured with `project_id = "gogotravel"` in `supabase/config.toml`. From `supabase/`:

```
supabase login
supabase link --project-ref <project-ref>
```

The project ref is in the Supabase dashboard URL (`supabase.com/dashboard/project/<project-ref>`) or under Settings → General. Ask whoever created the project (or check the team's shared credentials) for the ref if you don't have dashboard access yet.

### 1.3 Get your env vars

From the dashboard: **Settings → API**. You need:

- `Project URL`
- `anon` public key

Create `frontend/.env.local` (this file is gitignored — never commit it):

```
NEXT_PUBLIC_SUPABASE_URL=<project-url>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
```

Never put the `service_role` key in the frontend or in any committed file — it bypasses RLS entirely.

### 1.4 (Optional) Local dev database

You do **not** need this to develop day to day. If `frontend/.env.local` points at the cloud project's URL/anon key (the default setup), `npm run dev` talks directly to the real cloud DB — no Docker, no `supabase start`, nothing else to run.

A local stack is only worth it when you want an isolated sandbox — e.g. multiple people coding at once and not wanting to step on each other's test data, or testing a risky migration before it touches the shared DB. If/when you want that:

```
cd supabase
supabase start
```

First run downloads Docker images (a few minutes). Then apply migrations to it:

```
supabase db reset
```

This wipes the local DB and replays every file in `supabase/migrations/` in order, plus `seed.sql` if one exists. To point the frontend at this local stack instead of the cloud one, swap the values in `frontend/.env.local` for the local `API URL`/`anon key` printed by `supabase start` (and swap back when you want the cloud DB again).

---

## 2. Daily workflow

**The normal case — connected directly to the cloud project (no local stack running):**

```
cd frontend
npm run dev             # Next.js dev server, uses frontend/.env.local
```

That's it. No `supabase start` needed.

**Only if you're using a local stack (see §1.4):**

```
cd supabase
supabase start          # boots local stack if not already running
supabase db reset       # if you pulled new migrations, replay them locally
cd ../frontend
npm run dev
```

**Making a schema change:**

1. Create a new migration file:

   ```
   supabase migration new <short_description>
   ```

   This creates `supabase/migrations/<timestamp>_<short_description>.sql`. Never hand-edit an already-applied/committed migration — always add a new one, even for small fixes.
2. Write the SQL (tables, indexes, and RLS policies — see `03-Architecture.md` §5 for the authorization pattern; every new table needs `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` plus policies, not just the table itself).
3. *(Optional — only if you run the local Docker stack, §1.4)* test it locally first with `supabase db reset`. In the cloud-only workflow, skip this: review the SQL carefully, then push — during validation stage the cloud DB holds only test data, so a bad migration is recoverable.
4. Push it to the cloud project:

   ```
   supabase db push
   ```

   This applies only the migrations the cloud project hasn't seen yet, in order.
5. Regenerate the TypeScript types the frontend uses (do this on **every** schema change so queries stay compile-time-checked):

   ```
   supabase gen types typescript --linked > ../frontend/types/database.ts
   ```
6. Commit the migration file to git along with the regenerated types and any related frontend code.

**If you started a local stack, stop it when done (optional — safe to leave running too):**

```
supabase stop
```

---

## 3. Team conventions

- **Migrations are the source of truth for schema.** Don't make ad-hoc changes in the Supabase dashboard's table editor — they won't be tracked in git and other teammates/environments won't get them. If you experiment in the dashboard, capture the result as a migration file afterward.
- **One migration per logical change**, not one giant file. Makes it easier to review and to bisect if something breaks.
- **Migrations already pushed to the cloud project are immutable.** If you need to fix something, add a new migration (e.g. `ALTER TABLE ...`) rather than editing an old file — teammates and the cloud project have already applied the old version.
- **Local stack = your sandbox.** The shared cloud project is for staging/team-visible data. Do your day-to-day feature work against `supabase start`'s local DB so you're not clobbering teammates' test data or, eventually, real users.
- **`.env.local` is per-person, never committed.** If the shared cloud project's keys or URL change, whoever finds out should notify the team (Slack/etc.) rather than assuming everyone will notice.
- **Getting someone new set up:** they need (a) an invite to the Supabase org/project from Settings → Team, (b) the Supabase CLI installed (Docker only if they want a local sandbox), (c) `supabase link` against the shared project ref, and (d) their own `.env.local`. Everything else (schema, RLS) comes for free from `supabase db reset` against the committed migrations.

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

Local Supabase Studio (a dashboard-like UI for your local DB) is available at the URL printed by `supabase start` / `supabase status`, typically `http://localhost:54323`.

---

*If a step here stops matching reality (CLI flags change, project gets renamed, etc.), update this doc — it's meant to stay accurate, not historical.*
