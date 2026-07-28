# Product Requirements Document (PRD)
### GoGoTravel — Feature Specification

| | |
|---|---|
| **Document** | Product Requirements Document |
| **Product** | GoGoTravel |
| **Version** | 0.5 |
| **Last updated** | 2026-07-27 |
| **Status** | Approved for build — Phase 1 in progress |
| **Related** | 01-BRD.md (UC-01 to UC-31) · 03-Architecture.md |

Every feature with acceptance criteria, traced to business requirements (BR1–BR9) and use cases (UC-01–UC-31).

**Phase 1 scope: F2, F3, F4 (UC-03 to UC-18)**, on top of F1 from Phase 0. Everything else is later.

---

## 1. Overview

```mermaid
flowchart TD
    T["TRIP"] --> D["Timeline: what happens, when"]
    T --> M["Map: where we go"]
    T --> B["Budget: cost, who owes whom"]
    T --> P["People: who comes, who decides"]
    A["ACTIVITY"] -.->|on a day| D
    A -.->|at a place| M
    A -.->|costs money| B
    A -.->|voted on| P
```

An Activity links to a Place, an Expense, and the group's votes and comments. Four views, one source of truth.

```mermaid
flowchart LR
    F1["F1 Accounts"] --> F2["F2 Trips"] --> F3["F3 Members"] --> F4["F4 Timeline"]
    F4 --> F6["F6 Budget"]
    F4 --> F5["F5 Map"]
    F4 --> F7["F7 Votes"]
    F4 --> F8["F8 Share view"]
    F9["F9 Realtime"] -.->|cross-cutting| F4
```

---

## 2. Roles and Permissions

```mermaid
flowchart LR
    G["Guest"] --> V["Viewer: view, log own expense, vote, comment"]
    V --> E["Editor: + activities and places"]
    E --> O["Organizer: + settings, invites, roles, share link, delete"]
```

| Capability | Organizer | Editor | Viewer | Guest | Use case |
|---|---|---|---|---|---|
| View trip | yes | yes | yes | public page only | UC-14, UC-30 |
| Edit trip details | yes | no | no | no | UC-05 |
| Add / edit activities and places | yes | yes | no | no | UC-15 to UC-20 |
| Log expenses | yes | yes | yes (note 1) | no | UC-22 |
| Edit / delete an expense | any | own only | own only | no | UC-24 |
| Vote / comment | yes | yes | yes | no | UC-27, UC-28 |
| Generate / revoke invite links | yes | no | no | no | UC-07, UC-09 |
| Change roles / remove members | yes | no | no | no | UC-10, UC-11 |
| Set own attendance | yes | yes | yes | no | UC-12 |
| Leave trip | no (note 2) | yes | yes | n/a | UC-13 |
| Publish / unpublish share link | yes | no | no | no | UC-29 |
| Delete trip | yes | no | no | no | UC-06 |

1. Viewers can log an expense they paid, so nobody is left out of the money picture, but cannot restructure the itinerary.
2. A trip always has an owner; the organizer deletes instead of leaving. Ownership transfer is deferred.
3. Guests see a sanitized projection: never member emails, and budget only if the organizer opted in.

"Organizer" is the product name for the system role `owner`. Every trip has exactly one.

---

## 3. Features

### F1 — Accounts and Authentication

| | |
|---|---|
| Requirement / Use cases | BR1 · UC-01, UC-02 |
| Phase / Priority | 0 · Must |
| User story | As a traveler, I want to sign up and log in so my trips are saved and tied to me. |
| Description | Email and password sign-up plus optional Google login. A user has a profile (display name, avatar) visible to co-members. |

| AC | Criterion | UC |
|---|---|---|
| AC1 | A new user can register with email and password, or Google | UC-01 |
| AC2 | A returning user can log in and see their trips | UC-02 |
| AC3 | A logged-out user cannot reach private trip data; a private URL redirects to login and then back | UC-02 |
| AC4 | A user has a display name and optional avatar visible to co-members | UC-01 |

### F2 — Trip Management (Phase 1)

| | |
|---|---|
| Requirement / Use cases | BR2 · UC-03 to UC-06 |
| Phase / Priority | 1 · Must |
| User story | As an organizer, I want to create a trip with basic details so the group has a shared home for it. |
| Description | Create a trip with name, destination, dates and currency; optional cover and description. Edit or delete later. The trip contains everything else. |

| Field | Required | Notes |
|---|---|---|
| Name | yes | Shown on dashboard and share page |
| Destination | yes | Free text; also centres the map later |
| Start / end date | yes | One Day per date; end not before start |
| Currency | yes | Single per trip |
| Cover image | no | Supabase Storage |
| Description | no | Short blurb |

| AC | Criterion | UC |
|---|---|---|
| AC1 | Organizer can create a trip with name, destination and date range; a Day is generated per date | UC-04 |
| AC2 | The trip appears on the dashboard of every member | UC-03 |
| AC3 | Organizer can edit details and delete the trip, with typed confirmation; deletion is permanent | UC-05, UC-06 |
| AC4 | The trip shows a computed summary: days, members, total budget | UC-03 |
| AC5 | Changing the date range adds or removes days; removing days holding activities needs confirmation | UC-05 |
| AC6 | End date cannot precede start date | UC-04 |

### F3 — Members and Invitations (Phase 1)

| | |
|---|---|
| Requirement / Use cases | BR3 · UC-07 to UC-13 |
| Phase / Priority | 1 · Must |
| User story | As an organizer, I want to invite friends and set their role so the right people can plan together. |
| Description | Invitation is by shareable link only in v1; the link is pasted into the group chat. A link carries a role and can be revoked. Revoking does not remove members who already joined. |

```mermaid
stateDiagram-v2
    [*] --> Active: UC-07 generated
    Active --> Active: opened, member joins (UC-08)
    Active --> Revoked: UC-09 revoked
    Active --> Expired: expiry passes
    Revoked --> [*]
    Expired --> [*]
```

| AC | Criterion | UC |
|---|---|---|
| AC1 | Organizer can generate an invite link for a chosen role, editor or viewer | UC-07 |
| AC2 | Opening a valid link joins the trip, creating an account first if needed; the token survives the auth redirect | UC-08 |
| AC3 | A revoked or expired link says so and adds no one; an existing member reopening a link is a no-op | UC-08, UC-09 |
| AC4 | Organizer can change a member's role or remove them; removal preserves that member's expenses and shares | UC-10, UC-11 |
| AC5 | Each member can set attendance; non-organizers can leave the trip | UC-12, UC-13 |
| AC6 | The members list shows everyone with role and attendance | UC-12 |
| AC7 | A member cannot change their own role, enforced in the database | UC-10 |

### F4 — Timeline (Phase 1)

| | |
|---|---|
| Requirement / Use cases | BR4 · UC-14 to UC-18 |
| Phase / Priority | 1 · Must |
| User story | As a member, I want a day-by-day timeline of activities so I understand the flow of the trip. |
| Description | A Day per date. Members add Activities under a day; each has a status and sort order and can be dragged within or between days. |

| Field | Required | Notes |
|---|---|---|
| Title | yes | The only required field |
| Start time | no | Sorts within the day when present |
| Category | no | food, sightseeing, transport, stay, other |
| Notes | no | Free text |
| Place | no | Links to F5, Phase 3 |
| Status | auto | `idea` on creation |

| AC | Criterion | UC |
|---|---|---|
| AC1 | Days are generated from the date range and shown in date order | UC-14 |
| AC2 | Editors can add an activity with a title plus optional time, category, notes | UC-15 |
| AC3 | An activity can be idea, maybe or confirmed; new ones default to idea | UC-17 |
| AC4 | Activities can be reordered within a day and moved between days; order persists for everyone | UC-18 |
| AC5 | An activity can optionally link to a Place and an Expense | UC-20, UC-22 |
| AC6 | Viewers see the timeline read-only, with server-side rejection if they try to write | UC-14 |
| AC7 | Deleting an activity removes its votes and comments but leaves any linked expense intact | UC-16 |

### F5 — Places and Map

| | |
|---|---|
| Requirement / Use cases | BR5 · UC-19 to UC-21 |
| Phase / Priority | 3 · Could |
| User story | As a member, I want to see the places we will visit on a map so I understand where we are going. |
| Description | Places (name, address, coordinates, notes, category) render as pins. A place can be attached to many activities; selecting one highlights the other. |

| AC | Criterion | UC |
|---|---|---|
| AC1 | A member can add a place by geocoding an address or dropping a pin | UC-19 |
| AC2 | Places render as pins, centred on the destination | UC-21 |
| AC3 | Clicking a pin shows details and linked activities | UC-21 |
| AC4 | A place can be linked to an activity; unlinking never deletes the place | UC-20 |
| AC5 | If geocoding fails, a place can still be saved with name and notes | UC-19 |

### F6 — Budget and Cost Splitting (signature feature)

| | |
|---|---|
| Requirement / Use cases | BR6 · UC-22 to UC-26 |
| Phase / Priority | 2 · Should |
| User story | As a member, I want shared costs tracked and split so I know exactly what I owe or am owed. |
| Description | Log an Expense (title, amount, payer, optional activity). Split equally among members going, among a subset, or by custom amounts. The app computes balances and a simplified settlement. Single currency. |

| Mode | Participants | Amount each | Validation |
|---|---|---|---|
| Equal (default) | Members marked going | Total / n | Remainder cents to earliest-joined |
| Subset | Hand-picked | Total / selected | At least one participant |
| Custom | Anyone given an amount | Typed | Must sum exactly to the total |

```mermaid
flowchart LR
    E["Expense: amount, payer"] --> S["Shares: one row per participant"]
    S --> B["Balance = paid minus owed"]
    B --> T["Settlement: minimal X pays Y Z"]
```

| # | Rule |
|---|---|
| R1 | Everyone in a split must be a signed-up trip member |
| R2 | Shares always sum exactly to the amount; equal-split remainder cents go to earliest-joined |
| R3 | Custom splits that do not sum are blocked, with the difference shown |
| R4 | Removing a member keeps their expenses and shares so balances stay correct |
| R5 | Only the payer or the organizer may edit or delete an expense |
| R6 | Settlement is informational; v1 processes no payments |

| AC | Criterion | UC |
|---|---|---|
| AC1 | Any member, viewers included, can add an expense with amount, payer and title | UC-22 |
| AC2 | An expense can split equally, among a subset, or by custom amounts | UC-23 |
| AC3 | Shares sum exactly to the amount; non-summing custom splits and amounts at or below zero are rejected | UC-22, UC-23 |
| AC4 | The budget view shows total trip cost and cost per person | UC-25 |
| AC5 | Each member sees their balance, or "settled up" at zero | UC-25 |
| AC6 | A settlement summary shows the minimal set of transactions | UC-26 |
| AC7 | An expense can optionally link to an activity so timeline items show cost | UC-22 |
| AC8 | Balances stay correct after a member involved in expenses is removed | UC-24, UC-11 |
| AC9 | Editing or deleting an expense recomputes shares and balances | UC-24 |

### F7 — Group Decisions

| | |
|---|---|
| Requirement / Use cases | BR7 · UC-27, UC-28 |
| Phase / Priority | 4 · Could |
| User story | As a member, I want to vote and comment on activities so we decide together instead of in the group chat. |
| Description | Members upvote activities and leave comments. Vote counts help the organizer promote ideas to confirmed. |

| AC | Criterion | UC |
|---|---|---|
| AC1 | Members can upvote an activity; one vote each, tapping again removes it | UC-27 |
| AC2 | Members can comment; empty comments are rejected | UC-28 |
| AC3 | Vote counts are visible to all members | UC-27 |
| AC4 | Comments show author and timestamp; authors delete their own, the organizer can delete any | UC-28 |

### F8 — Shared Read-Only View

| | |
|---|---|
| Requirement / Use cases | BR8 · UC-29, UC-30 |
| Phase / Priority | 4 · Should |
| User story | As an organizer, I want to share a clean view of the trip so anyone can understand it, even without an account. |
| Description | A public-by-link, mobile-first read-only page: days, activities, places, and optionally a budget summary. |

| Data | Shown to guests |
|---|---|
| Trip name, destination, dates | yes |
| Days and activities | yes, confirmed items emphasized |
| Places and pins | yes |
| Budget totals | only if the organizer opts in |
| Per-person balances | never |
| Member emails, avatars, attendance | never |
| Comments and votes | never |

| AC | Criterion | UC |
|---|---|---|
| AC1 | Organizer can toggle the public link on and off; off kills the URL immediately | UC-29 |
| AC2 | Anyone with the link sees a read-only mobile-friendly view without signing in | UC-30 |
| AC3 | The organizer chooses whether budget details are included; excluded by default | UC-29 |
| AC4 | The view never exposes member emails or private data; the slug is unguessable | UC-30 |
| AC5 | An unpublished or unknown slug shows a clear "this trip isn't shared" page | UC-30 |

### F9 — Realtime Collaboration

| | |
|---|---|
| Requirement / Use cases | BR9 · UC-31 |
| Phase / Priority | 4 · Could, largely free with Supabase |
| User story | As a member, I want to see others' changes live so we can plan together in the moment. |
| Description | Edits appear for other members without a manual refresh. |

| AC | Criterion | UC |
|---|---|---|
| AC1 | A change by one member appears for others within a few seconds | UC-31 |
| AC2 | No manual refresh is required | UC-31 |
| AC3 | If the connection drops, no data is lost; the view reconciles on next load | UC-31 |

---

## 4. Priority and Build Order

```mermaid
flowchart LR
    P0["Phase 0: F1"] --> P1["Phase 1: F2, F3, F4"]
    P1 --> P2["Phase 2: F6"]
    P2 --> P3["Phase 3: F5"]
    P3 --> P4["Phase 4: F7, F8, F9"]
    P1 -.->|test with a real group first| P2
```

| Priority | Features | Why |
|---|---|---|
| Must, v1 spine | F1, F2, F3, F4 | Without these there is no product |
| Should, differentiator | F6, F8 | Where we beat chat plus spreadsheets |
| Could | F5, F7, F9 | Enrichment once the loop works |
| Won't, this version | Bookings, AI itineraries, native apps, multi-currency, ownership transfer | Out of scope |

---

## 5. Primary Flows

```mermaid
flowchart LR
    A1["UC-01 Sign up"] --> A2["UC-04 Create trip"] --> A3["UC-07 Invite link"] --> A4["UC-15 Add activities"] --> A5["UC-29 Share link"]
```

```mermaid
flowchart LR
    B1["UC-08 Join"] --> B2["UC-14 See timeline"] --> B3["UC-12 Set attendance"] --> B4["UC-27 Vote"] --> B5["UC-22 Log expense"]
```

| Flow | Actor | Success looks like |
|---|---|---|
| A, organizer creates a trip | Organizer | Trip created and link shared in under 5 minutes |
| B, member joins and contributes | Member | A non-organizer contributes without being asked twice |
| C, settling up (UC-25, UC-26) | Everyone | Nobody builds a spreadsheet after the trip |

---

## 6. Non-Functional Requirements

| Area | Requirement | Judged by |
|---|---|---|
| Usability | Mobile-first; a non-technical family member understands a trip in 30 seconds | Watch someone try it |
| Performance | Trip views load quickly on mobile data; long lists paginated | Feels instant on a phone |
| Security | Trip data private to members, enforced in Postgres | Architecture §5, role tests below |
| Reliability | No data loss on edits; changes persist immediately | Refresh shows the truth |
| Accessibility | Readable contrast, keyboard-navigable core flows | Tab through create-trip and add-activity |
| Error handling | Destructive actions confirm; blocked actions explain why in plain language | No raw error text on screen |

---

## 7. Definition of Done

| # | Check | Reference |
|---|---|---|
| 1 | Every AC passes manually on mobile and desktop | §3 |
| 2 | Permissions verified for all three roles; a viewer's blocked action fails server-side | §2 |
| 3 | Empty, loading and error states exist | §6 |
| 4 | Schema changes landed as a migration with RLS policies in the same file | Architecture §5.2, Guide §3.1 |
| 5 | TypeScript types regenerated after any schema change | Guide §2 |
| 6 | The feature's use cases walked end to end, alternate paths included | BRD §6 |

---

## 8. Traceability

| BR | Feature | Use cases | Phase | Priority |
|---|---|---|---|---|
| BR1 | F1 Accounts | UC-01, UC-02 | 0 | Must |
| BR2 | F2 Trips | UC-03 to UC-06 | 1 | Must |
| BR3 | F3 Members and invites | UC-07 to UC-13 | 1 | Must |
| BR4 | F4 Timeline | UC-14 to UC-18 | 1 | Must |
| BR6 | F6 Budget and splitting | UC-22 to UC-26 | 2 | Should |
| BR5 | F5 Places and map | UC-19 to UC-21 | 3 | Could |
| BR7 | F7 Votes and comments | UC-27, UC-28 | 4 | Could |
| BR8 | F8 Public share view | UC-29, UC-30 | 4 | Should |
| BR9 | F9 Realtime | UC-31 | 4 | Could |

---

## 9. Resolved Questions

| # | Question | Answer |
|---|---|---|
| Q1 | How rich is voting? | Simple upvote in v1, not ranked |
| Q2 | Must an expense belong to an activity? | No, expenses are trip-level; linking is optional |
| Q3 | Does the share view show money? | Excluded by default, organizer opts in |
| Q4 | How are people invited? | Link only in v1 |
| Q5 | Can non-members be in a split? | No, signed-up members only |
| Q6 | Who can edit an expense? | The payer and the organizer |
