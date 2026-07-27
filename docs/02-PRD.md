# Product Requirements Document (PRD)
### GoGoTravel — Feature Specification

| | |
|---|---|
| **Document** | Product Requirements Document / Feature Spec |
| **Product** | GoGoTravel |
| **Version** | 0.2 |
| **Last updated** | 2026-07-27 |
| **Status** | Approved for build (v1) |
| **Related** | 01-BRD.md · 03-Architecture.md |

> **What this doc is:** the *what* at a product level — every feature explained, with user stories and acceptance criteria. This is the "docs explaining the features of the system" you asked for. It maps to the business requirements (BR1–BR8) in the BRD.

---

## 1. Product Overview

GoGoTravel organizes a group trip around a single shared object — the **Trip** — viewed four ways:

1. **Timeline** — what happens, and when (day by day)
2. **Map** — where we're going (places as pins)
3. **Budget** — what it costs and who owes whom
4. **People** — who's coming and who decides

The unifying idea: an **Activity** on the timeline can link to a **Place** on the map *and* to an **Expense** in the budget. Three views, one source of truth.

---

## 2. User Roles & Permissions

| Capability | Organizer | Editor | Viewer |
|---|:--:|:--:|:--:|
| View trip | ✅ | ✅ | ✅ |
| Edit trip details (name, dates) | ✅ | ❌ | ❌ |
| Add/edit activities & places | ✅ | ✅ | ❌ |
| Log expenses | ✅ | ✅ | ✅¹ |
| Vote / comment | ✅ | ✅ | ✅ |
| Generate / revoke invite links | ✅ | ❌ | ❌ |
| Change roles / remove members | ✅ | ❌ | ❌ |
| Set own attendance / leave trip | ✅² | ✅ | ✅ |
| Delete trip | ✅ | ❌ | ❌ |

> ¹ Viewers can log an expense they paid (so nobody is left out of the money picture), but cannot restructure the itinerary.
> ² The organizer cannot *leave* their own trip (there must always be an owner); they can delete it instead. Ownership transfer is deferred.

**Terminology note:** "Organizer" is the product-facing name for the system role `owner` (see Architecture §5). Every trip has exactly one owner: its creator.

---

## 3. Feature Specifications

Each feature lists a **user story**, **description**, and **acceptance criteria** (AC).

---

### F1 — Accounts & Authentication `→ BR1`

**User story:** *As a traveler, I want to sign up and log in so my trips are saved and tied to me.*

**Description:** Email-based sign-up/login. Optionally social login (Google) for speed. A logged-in user has a profile (name, avatar) shown to other members.

**Acceptance criteria:**
- AC1. A new user can register with email + password (or Google).
- AC2. A returning user can log in and see their trips.
- AC3. A logged-out user cannot access private trip data.
- AC4. A user has a display name and optional avatar visible to co-members.

---

### F2 — Trip Management `→ BR2`

**User story:** *As an organizer, I want to create a trip with basic details so the group has a shared home for it.*

**Description:** Create a trip with name, destination, start/end dates, optional cover image and description. Edit or delete later (archiving is deferred post-v1). The trip is the top-level container for everything else.

**Acceptance criteria:**
- AC1. Organizer can create a trip with name, destination, and date range.
- AC2. Trip appears on the organizer's dashboard.
- AC3. Organizer can edit trip details and delete the trip.
- AC4. Trip shows a computed summary: number of days, members, total budget.

---

### F3 — Members & Invitations `→ BR3`

**User story:** *As an organizer, I want to invite friends and set their role so the right people can plan together.*

**Description:** Invitation is by **shareable link only** in v1 (no email sending — the link is pasted into the group chat, which is where the group already talks). The organizer generates an invite link with a role baked in (join-as-editor or join-as-viewer) and can revoke it at any time; revoking does not remove members who already joined. Opening a valid link while signed in (or after signing up) adds the person to the trip with that role. Members list shows who's going. Members can mark themselves "going / not going / maybe."

**Acceptance criteria:**
- AC1. Organizer can generate an invite link for a chosen role (editor or viewer).
- AC2. A person opening a valid link can join the trip (creating an account first if needed) and lands on the trip timeline.
- AC3. Organizer can revoke an invite link; a revoked or expired link shows a clear "invite no longer valid" message and adds no one.
- AC4. Organizer can change a member's role or remove them. Removing a member revokes their access but preserves any expenses/shares they appear in (see F6).
- AC5. Each member can set their attendance status (going/maybe/no); non-organizers can leave the trip themselves.
- AC6. The members list shows everyone with role and attendance.

---

### F4 — Timeline / Itinerary `→ BR4`

**User story:** *As a member, I want a day-by-day timeline of activities so I understand the flow of the trip.*

**Description:** The trip auto-generates a **Day** for each date in the range. Under each day, members add **Activities** (title, optional time, optional linked place, category, notes). Activities have a **status**: `idea`, `maybe`, or `confirmed`. Activities can be reordered within a day and moved between days (drag-and-drop).

**Acceptance criteria:**
- AC1. Days are generated from the trip's date range.
- AC2. Editors can add an activity to a day with title and optional start time.
- AC3. An activity can be marked idea / maybe / confirmed.
- AC4. Activities can be reordered and moved between days.
- AC5. An activity can optionally link to a Place (F5) and an Expense (F6).
- AC6. Viewers see the timeline read-only.

---

### F5 — Places & Map `→ BR5`

**User story:** *As a member, I want to see the places we'll visit on a map so I understand where we're going.*

**Description:** Add **Places** (name, address, coordinates, notes, category). Places appear as pins on a map view. A place can be attached to one or more activities. Selecting a place highlights its pin and vice versa.

**Acceptance criteria:**
- AC1. A member can add a place by searching/geocoding an address or dropping a pin.
- AC2. Places render as pins on the trip's map view.
- AC3. Clicking a pin shows the place details and any linked activities.
- AC4. A place can be linked to an activity on the timeline.

---

### F6 — Budget & Cost Splitting `→ BR6` ⭐ *Signature feature*

**User story:** *As a member, I want shared costs tracked and split so I know exactly what I owe or am owed.*

**Description:** Log an **Expense** (title, amount, who paid, optional linked activity). Choose how it splits — equally among all going members, among a selected subset, or by custom amounts. GoGoTravel computes each person's **balance** and a simplified **"who owes whom"** settlement. Single trip currency for v1.

**Rules:**
- Everyone in a split must be a signed-up trip member (no "ghost" participants in v1).
- Equal splits are computed to the cent; any remainder cents are distributed deterministically (one extra cent each to the earliest-joined participants) so shares always sum exactly to the expense amount.
- Money history is immutable to membership changes: removing a member from the trip keeps their expenses and shares so everyone else's balances stay correct.
- Custom splits must sum to the expense amount; the form blocks saving otherwise.

**Acceptance criteria:**
- AC1. A member can add an expense with amount, payer, and title.
- AC2. An expense can split equally, among a subset, or by custom amounts.
- AC3. Shares always sum exactly to the expense amount (rounding rule above); custom splits that don't sum are rejected.
- AC4. The budget view shows total trip cost and cost per person.
- AC5. Each member sees their personal balance (owed / owing).
- AC6. A settlement summary shows the minimal set of "X pays Y $Z" transactions.
- AC7. An expense can optionally link to an activity (so timeline items show cost).
- AC8. Balances remain correct after a member involved in expenses is removed from the trip.

---

### F7 — Group Decisions (Voting & Comments) `→ BR7`

**User story:** *As a member, I want to vote and comment on activities so we decide together instead of in the group chat.*

**Description:** Any member can **vote** (e.g., thumbs up / interested) on an activity that's still an `idea` or `maybe`, and leave **comments**. Vote counts help the organizer promote ideas to `confirmed`. Comments are threaded under the activity.

**Acceptance criteria:**
- AC1. Members can upvote/react to an activity.
- AC2. Members can comment on an activity.
- AC3. Vote counts are visible to all members.
- AC4. Comments show author and timestamp.

---

### F8 — Shared Read-Only View `→ BR8`

**User story:** *As an organizer, I want to share a clean view of the trip so anyone can understand it at a glance — even without an account.*

**Description:** Generate a **public-by-link** read-only page showing the trip: days, activities, places on a map, and (optionally) budget summary. Mobile-first. This is the "alignment payoff" — what you paste into the group chat.

**Acceptance criteria:**
- AC1. Organizer can toggle a public share link on/off.
- AC2. Anyone with the link sees a read-only, mobile-friendly trip view.
- AC3. The organizer can choose whether budget details are included in the shared view.
- AC4. The shared view does not expose member emails or private data.

---

### F9 — Realtime Collaboration *(cross-cutting)*

**User story:** *As a member, I want to see others' changes live so we can plan together in the moment.*

**Description:** When multiple members are viewing a trip, edits (new activities, expenses, votes) appear without a manual refresh.

**Acceptance criteria:**
- AC1. A change made by one member appears for others within a few seconds.
- AC2. No manual refresh is required to see updates.

---

## 4. Feature Priority (MoSCoW)

| Priority | Features |
|---|---|
| **Must have (v1 spine)** | F1 Auth, F2 Trips, F3 Members, F4 Timeline |
| **Should have (v1 differentiator)** | F6 Budget & Splitting, F8 Shared view |
| **Could have** | F5 Map, F7 Voting/Comments, F9 Realtime |
| **Won't have (this version)** | Bookings, AI itineraries, native apps, multi-currency |

> Rationale: ship the **spine** (F1–F4) first to validate the core loop, then the **money** differentiator (F6), then enrich with map and group decisions.

---

## 5. Primary User Flows

**Flow A — Organizer creates a trip**
1. Sign up / log in → 2. Create trip (name, destination, dates) → 3. Invite members → 4. Add days' activities → 5. Share link with the group.

**Flow B — Member joins and contributes**
1. Open invite → 2. Join (sign up if needed) → 3. See the timeline → 4. Vote on ideas / add a place → 5. Log an expense they paid.

**Flow C — Settling up after the trip**
1. Open Budget tab → 2. Review total and personal balance → 3. Read "who owes whom" → 4. Settle outside the app (v1 doesn't process payments).

---

## 6. Non-Functional Requirements

- **Usability:** mobile-first; a non-technical family member can understand a trip in under 30 seconds.
- **Performance:** trip views load quickly on mobile data.
- **Security:** trip data is private to members; row-level access enforced.
- **Reliability:** no data loss on edits; changes persist immediately.
- **Accessibility:** readable contrast, keyboard-navigable core flows.

---

## 7. Resolved Product Questions

- Voting is simple (👍 / interested) in v1 — not ranked/preference-based.
- Expenses are trip-level; linking to an activity is supported but never required.
- Public share view excludes budget by default; the organizer opts in (F8 AC3).
- Invitations are link-only in v1; email invitations are deferred (see F3).
- Expense splits include signed-up trip members only; ghost members are deferred (see F6).

---

*See **03-Architecture.md** for how these features are realized technically.*
