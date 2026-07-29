# Business Requirements Document (BRD)
### GoGoTravel — Collaborative Group Trip Planner

| | |
|---|---|
| **Document** | Business Requirements Document |
| **Product** | GoGoTravel |
| **Version** | 0.5 |
| **Last updated** | 2026-07-27 |
| **Status** | Approved for build — Phase 1 in progress |

The *why* and *what*: problem, users, scope, use cases, success measures. Features are in the PRD, technical design in the Architecture doc.

```mermaid
flowchart LR
    A["01-BRD<br/>why, who, use cases"] --> B["02-PRD<br/>features, acceptance criteria"]
    B --> C["03-Architecture<br/>how it is built"]
    C --> D["04-Supabase-Guide<br/>how to run it"]
```

---

## 1. Summary

| | |
|---|---|
| Product in one line | One shared home for a group trip: timeline, map, money, decisions |
| Core value | Alignment — everyone knows what the trip is, when things happen, what they pay |
| Primary user | The Organizer, planning for 3–8 friends or family |
| Stage | Validation — a real product built to learn |
| Not in v1 | Bookings, payments, AI itineraries, native apps, multi-currency |
| Now building | **Phase 1 spine** — UC-03 to UC-18 (see §6) |

---

## 2. Problem

| # | Pain today | Felt by | Addressed by |
|---|---|---|---|
| P1 | Plans scattered across chat, sheets, bookmarks | Everyone | Timeline (F4) |
| P2 | No single source of truth | Members | Trip as container (F2) |
| P3 | Reconciling who paid what is tedious | Whoever fronted costs | Budget and splitting (F6) |
| P4 | Decisions stall in the group chat | Organizer | Voting and comments (F7) |
| P5 | Non-organizers are in the dark | Viewers | Share view (F8), mobile-first UI |

| Tool | Timeline | Map | Group money | Group decisions |
|---|---|---|---|---|
| Chat + spreadsheet | manual | no | manual | chaotic |
| TripIt | bookings only | weak | no | no |
| Wanderlog | yes | yes | weak | weak |
| Splitwise | no | no | yes | no |
| **GoGoTravel** | yes | yes | yes | yes |

**The gap:** no tool makes a group trip's timeline, places and money feel like one thing.

---

## 3. Goals

| ID | Goal / Objective | Measured by (§7) |
|---|---|---|
| G1 | Validate that groups adopt a dedicated tool over chat and spreadsheets | Trips created, members per trip |
| G2 | Learn which pillar drives engagement | Activities, expenses, votes per trip |
| G3 | Build a foundation that can grow if validation succeeds | Qualitative |
| O1 | Create a trip and invite the group in under 5 minutes | Time to first invite |
| O2 | Every member gets a clear, mobile-friendly view | Return visits by non-organizers |
| O3 | Answer "who owes whom" automatically | Expenses logged per trip |
| O4 | In-app decisions replace the group-chat spiral | Votes and comments per trip |

---

## 4. Scope

| Area | In scope (v1) | Deferred |
|---|---|---|
| Accounts | Email and Google sign-in, profile | SSO, orgs |
| Trips | Create, edit, delete, dashboard | Archive, templates, duplication |
| Members | Invite links with roles, attendance | Email invitations, ownership transfer |
| Timeline | Days, activities, status, drag-and-drop | Travel-time and route optimization |
| Map | Places, pins, activity-place link | Offline maps, directions |
| Money | Expenses, 3 split modes, balances, settlement | Real payments, multi-currency, ghost members |
| Decisions | Upvotes, comments | Ranked voting, polls with deadlines |
| Sharing | Public read-only link | PDF or calendar export |
| Platform | Mobile-responsive web | Native apps, offline mode |
| Intelligence | none | AI-generated itineraries |

Deferred items are candidates for later phases, not rejections.

---

## 5. Users

```mermaid
flowchart LR
    O["Organizer (owner)"] -->|creates| T["Trip"]
    O -->|invite link| E["Editor"]
    O -->|invite link| V["Viewer"]
    O -->|public link| G["Guest, no account"]
    E --> T
    V --> T
    G -.->|read-only| T
```

| Actor | System role | Primary need | Can do |
|---|---|---|---|
| Trip Organizer | `owner` | Fast setup and control | Everything, including members, settings, delete |
| Group Member | `editor` | Contribute to the plan | Itinerary, places, expenses, votes |
| Group Member | `viewer` | Clarity | View all, log expenses they paid, vote, comment |
| Guest | none | Understand the trip | Read the public share page only |

Primary persona: the Organizer, planning for 3–8 friends or family.

---

## 6. Use Cases

31 use cases. Each table gives actor, precondition, main flow, alternates and errors, result.

```mermaid
flowchart LR
    G["Guest"] --> A1["Accounts UC-01,02"]
    G --> A8["Sharing UC-29,30,31"]
    V["Viewer"] --> A2["Trips UC-03..06"]
    V --> A4["Timeline UC-14..18"]
    V --> A6["Budget UC-22..26"]
    V --> A7["Decisions UC-27,28"]
    E["Editor"] --> A4
    E --> A5["Places UC-19..21"]
    O["Organizer"] --> A2
    O --> A3["Members UC-07..13"]
    O --> A8
    V -.->|inherits| G
    E -.->|inherits| V
    O -.->|inherits| E
```

### 6.1 Catalogue

| ID | Use case | Actor | Feature | Phase |
|---|---|---|---|---|
| UC-01 | Sign up | Guest | F1 | 0 |
| UC-02 | Log in / log out | Member | F1 | 0 |
| UC-03 | View my trips (dashboard) | Member | F2 | **1** |
| UC-04 | Create a trip | Member | F2 | **1** |
| UC-05 | Edit trip details | Organizer | F2 | **1** |
| UC-06 | Delete a trip | Organizer | F2 | **1** |
| UC-07 | Generate an invite link | Organizer | F3 | **1** |
| UC-08 | Join a trip via invite link | Guest / Member | F3 | **1** |
| UC-09 | Revoke an invite link | Organizer | F3 | **1** |
| UC-10 | Change a member's role | Organizer | F3 | **1** |
| UC-11 | Remove a member | Organizer | F3 | **1** |
| UC-12 | Set my attendance | Member | F3 | **1** |
| UC-13 | Leave a trip | Editor / Viewer | F3 | **1** |
| UC-14 | View the timeline | Member | F4 | **1** |
| UC-15 | Add an activity | Editor+ | F4 | **1** |
| UC-16 | Edit / delete an activity | Editor+ | F4 | **1** |
| UC-17 | Change an activity's status | Editor+ | F4 | **1** |
| UC-18 | Reorder / move an activity | Editor+ | F4 | **1** |
| UC-19 | Add a place | Editor+ | F5 | 3 |
| UC-20 | Link a place to an activity | Editor+ | F5 | 3 |
| UC-21 | Browse the map | Member | F5 | 3 |
| UC-22 | Log an expense | Member incl. viewer | F6 | 2 |
| UC-23 | Split an expense (subset / custom) | Member | F6 | 2 |
| UC-24 | Edit / delete an expense | Payer / Organizer | F6 | 2 |
| UC-25 | See my balance | Member | F6 | 2 |
| UC-26 | See who owes whom | Member | F6 | 2 |
| UC-27 | Vote on an activity | Member | F7 | 4 |
| UC-28 | Comment on an activity | Member | F7 | 4 |
| UC-29 | Publish / unpublish the share link | Organizer | F8 | 4 |
| UC-30 | View a public trip page | Guest | F8 | 4 |
| UC-31 | See others' edits live | Member | F9 | 4 |
| UC-32 | Add something the trip needs bought or prepared | Editor+ | F10 | 2 |
| UC-33 | Claim or assign a prep item | Member | F10 | 2 |
| UC-34 | Tick a prep item off, optionally logging what it cost | Editor+ | F10 | 2 |
| UC-35 | Label myself with what I am looking after | Member | F11 | 1 |
| UC-36 | See a trip at a glance: countdown, who is coming, how full it is | Member | F12 | 2 |
| UC-37 | See what changed on a trip since I last looked | Member | F12 | 2 |
| UC-38 | See my trips ordered by what needs me | Member | F12 | 2 |

"Editor+" means organizer or editor. Phases match Architecture §8. **Phase 1 = UC-03 to UC-18**, on top of UC-01/02 from Phase 0.

UC-32 to UC-38 came out of brainstorms on 2026-07-29 and are **proposed, not committed** — they are written down so the shape survives, not because the design is settled. Expect the field lists and the phasing to move.

### 6.2 Accounts — UC-01, UC-02

| UC | Actor | Precondition | Main flow | Alternates and errors | Result |
|---|---|---|---|---|---|
| **UC-01** Sign up | Guest | none | 1. Open signup 2. Email + password, or Google 3. Account and profile created 4. Dashboard | Email already registered: offer login. Weak password: inline error. Arrived from an invite: continue to UC-08 | Signed-in user with a profile |
| **UC-02** Log in / out | Member | Account exists | 1. Enter credentials or Google 2. Dashboard. Log out clears the session | Wrong credentials: one generic message. Private URL while signed out: login, then back to that page | Session started or ended |

### 6.3 Trips — UC-03 to UC-06

```mermaid
stateDiagram-v2
    [*] --> Active: UC-04 create, days generated
    Active --> Active: UC-05 edit details
    Active --> Deleted: UC-06 delete, confirmed
    Deleted --> [*]
```

| UC | Actor | Precondition | Main flow | Alternates and errors | Result |
|---|---|---|---|---|---|
| **UC-03** View my trips | Member | Signed in | 1. Open dashboard 2. See every trip I belong to with dates, destination, member count | No trips: empty state with "Create your first trip" | Entry point to any trip |
| **UC-04** Create a trip | Member, becomes Organizer | Signed in | 1. New trip 2. Name, destination, start and end date, currency; optional cover and description 3. Save: trip created, creator is `owner`, one Day per date 4. Land on timeline | End before start: blocked inline. Range over ~60 days: warn | A trip with days, ready to plan |
| **UC-05** Edit trip details | Organizer | I own the trip | 1. Trip settings 2. Change name, destination, dates, cover 3. Save | Extending dates adds days. Shrinking warns if removed days hold activities and needs confirmation. Non-organizers: no controls, rejected server-side | Trip updated, days consistent |
| **UC-06** Delete a trip | Organizer | I own the trip | 1. Settings, Delete 2. Confirm by typing the trip name 3. Trip and all its content removed 4. Dashboard | Cancel: nothing happens. Permanent in v1, no undo | Trip gone for everyone |

### 6.4 Members and invitations — UC-07 to UC-13

```mermaid
sequenceDiagram
    participant O as Organizer
    participant App as GoGoTravel
    participant F as Friend
    O->>App: UC-07 create invite link (editor or viewer)
    App-->>O: link /join/{token}
    O-->>F: paste in group chat
    F->>App: open link
    alt signed out
        App->>F: sign up or log in, token preserved
    end
    alt token valid
        App-->>F: UC-08 joined with the link's role, timeline
    else revoked or expired
        App-->>F: invite no longer valid
    end
```

| UC | Actor | Precondition | Main flow | Alternates and errors | Result |
|---|---|---|---|---|---|
| **UC-07** Generate invite link | Organizer | I own the trip | 1. Members, Invite 2. Pick the role the link grants 3. Copy `/join/{token}` 4. Paste in group chat | An active link for that role may be reused. Optional expiry | A link carrying a role |
| **UC-08** Join via invite link | Guest / Member | I have a link | 1. Open it 2. Sign up or log in if needed, token survives the redirect 3. Added with the link's role 4. Timeline | Revoked or expired: "no longer valid", nobody added. Already a member: no-op, role unchanged. Tampered token: same message | Membership created |
| **UC-09** Revoke invite link | Organizer | A link is active | 1. Members, Revoke 2. Link stops working at once | Members who already joined keep access; revoke is not removal | No further joins with that token |
| **UC-10** Change a member's role | Organizer | I own the trip | 1. Members, switch between editor and viewer 2. Permissions change at once | Owner's role cannot change, no transfer in v1. Nobody can change their own role, blocked in the database | Updated permissions |
| **UC-11** Remove a member | Organizer | Target is not the owner | 1. Members, Remove, confirm 2. Access revoked at once | Their expenses and shares are kept so balances stay correct. Rejoin needs a new invite | Access revoked, money intact |
| **UC-12** Set my attendance | Member | I am a member | 1. Members, set going / maybe / no 2. Visible to the group | Attendance is the default participant set for equal splits (UC-22) | The group knows who is coming |
| **UC-13** Leave a trip | Editor / Viewer | I am not the owner | 1. Members, Leave, confirm 2. Access lost, trip leaves my dashboard | The organizer cannot leave, they delete instead. Expenses and shares preserved | Self-removal |

### 6.5 Timeline — UC-14 to UC-18

```mermaid
stateDiagram-v2
    [*] --> idea: UC-15 created
    idea --> maybe
    maybe --> confirmed
    idea --> confirmed
    confirmed --> maybe: plans change
    maybe --> idea: parked
```

| UC | Actor | Precondition | Main flow | Alternates and errors | Result |
|---|---|---|---|---|---|
| **UC-14** View the timeline | Member | I am a member | 1. Open the trip 2. Days in date order, activities in sort order, showing time, status, place, cost | Viewers see the same without edit controls. Empty day: prompt to add | The shared plan at a glance |
| **UC-15** Add an activity | Editor+ | Editor or owner | 1. On a day, Add activity 2. Title required, optional time, category, notes, place 3. Save, appears for everyone | Empty title blocked. Status defaults to `idea`. Viewers rejected server-side | An activity on the timeline |
| **UC-16** Edit / delete an activity | Editor+ | Editor or owner | 1. Open it 2. Change fields, or delete with confirmation | Delete removes its votes and comments. A linked expense survives, losing only the link | Activity updated or removed |
| **UC-17** Change status | Editor+ | Editor or owner | 1. Toggle idea, maybe, confirmed 2. Timeline styles it accordingly | Usually driven by vote count (UC-27). Confirmed items lead the share view | The group knows what is locked in |
| **UC-18** Reorder / move | Editor+ | Editor or owner | 1. Drag within a day or onto another day 2. Order persists for everyone | Drop outside a day cancels. Concurrent reorders: last write wins on sort order | The day reads in the right order |

### 6.6 Places and map — UC-19 to UC-21 (Phase 3)

| UC | Actor | Precondition | Main flow | Alternates and errors | Result |
|---|---|---|---|---|---|
| **UC-19** Add a place | Editor+ | Editor or owner | 1. Map, search an address or drop a pin 2. Confirm name, category, notes 3. Save | No geocode result: manual pin. Geocoder down: save name and notes without coordinates | A place pinned to the trip |
| **UC-20** Link place to activity | Editor+ | Both exist | 1. From the activity, pick a place or create one inline 2. Activity shows location, pin lists the activity | One place serves many activities. Unlinking never deletes the place | Timeline and map agree |
| **UC-21** Browse the map | Member | I am a member | 1. Map tab 2. All pins; click for details and linked activities; selecting a timeline item highlights its pin | No places: empty state, map centred on destination | Spatial view of the trip |

### 6.7 Budget and splitting — UC-22 to UC-26 (Phase 2)

```mermaid
flowchart TD
    A["Expense: title, amount, payer"] --> B{"Split mode"}
    B -->|equal| C["Members marked going"]
    B -->|subset| D["Selected members"]
    B -->|custom| E["Typed amounts"]
    C --> F["Round to the cent, remainder<br/>cents to earliest-joined"]
    D --> F
    E --> G{"Sums to total?"}
    G -->|no| X["Blocked, difference shown"]
    G -->|yes| I["Save shares"]
    F --> I
    I --> J["Balance = paid minus owed"]
    J --> K["Greedy settlement: X pays Y Z"]
```

| Mode | Participants | Amount each | Typical use |
|---|---|---|---|
| Equal (default) | Members marked going | Total / n, remainder cents to earliest-joined | Group dinner |
| Subset | Hand-picked | Total / selected | Taxi taken by 3 of 6 |
| Custom | Anyone given an amount | Typed, must sum to total | Hotel rooms differ |

Worked example, 100 EUR dinner, 3 participants, Ana paid:

| Person | Paid | Share | Balance |
|---|---|---|---|
| Ana (joined first) | 100.00 | 33.34 | +66.66 |
| Ben | 0.00 | 33.33 | -33.33 |
| Chi | 0.00 | 33.33 | -33.33 |
| Total | 100.00 | 100.00 | 0.00 |

Settlement: Ben pays Ana 33.33, Chi pays Ana 33.33.

| UC | Actor | Precondition | Main flow | Alternates and errors | Result |
|---|---|---|---|---|---|
| **UC-22** Log an expense | Any member, viewers included | I am a member | 1. Budget, Add expense 2. Title, amount, payer, optional activity 3. Default split equal among members going 4. Save, balances update | Amount at or below zero blocked. Remainder cents to earliest-joined so shares sum exactly | A tracked shared cost |
| **UC-23** Split subset / custom | Member | Creating or editing an expense | 1. Choose subset or custom 2. Save | Custom not summing: blocked with the difference. Members only, no ghosts. Empty subset rejected | Shares reflect who benefited |
| **UC-24** Edit / delete an expense | Payer or Organizer | It exists | 1. Open it 2. Change amount, payer or split, or delete with confirmation 3. Shares recomputed | Others can view but not modify. Delete removes its shares | Corrected money picture |
| **UC-25** See my balance | Member | I am a member | 1. Budget tab 2. Trip total, cost per person, my balance labelled owed or owing | Zero: "settled up" | I know where I stand |
| **UC-26** See who owes whom | Member | Expenses exist | 1. Budget, Settle up 2. Minimal list of X pays Y Z | Payment happens outside the app, no mark-as-paid. Removed members still appear if non-zero | An actionable settlement plan |

### 6.8 Decisions — UC-27, UC-28 (Phase 4)

| UC | Actor | Precondition | Main flow | Alternates and errors | Result |
|---|---|---|---|---|---|
| **UC-27** Vote on an activity | Member | I am a member | 1. Tap the upvote 2. Count updates for everyone, tapping again removes it | One vote per person per activity. Feeds UC-17 | Visible group preference |
| **UC-28** Comment on an activity | Member | I am a member | 1. Open activity, write, post 2. Shows my name and time, live for others | Empty comment blocked. Authors delete their own, the organizer can delete any | Discussion where it belongs |

### 6.9 Sharing and realtime — UC-29 to UC-31 (Phase 4)

| UC | Actor | Precondition | Main flow | Alternates and errors | Result |
|---|---|---|---|---|---|
| **UC-29** Publish / unpublish share link | Organizer | I own the trip | 1. Settings, toggle Public link 2. Choose whether budget totals are included, off by default 3. Copy `/share/{slug}` | Toggling off kills the URL at once. The slug is unguessable | A link safe to paste anywhere |
| **UC-30** View a public trip page | Guest | Trip is public, I have the link | 1. Open it 2. Read-only mobile view: days, activities, places, budget only if enabled | Unpublished or wrong slug: "this trip isn't shared". Member emails never exposed | Anyone understands the trip fast |
| **UC-31** See others' edits live | Member | Two members have it open | 1. A edits 2. B updates within seconds without refreshing | Connection drops: view still refreshes on navigation, no data lost | Planning feels collaborative |

### 6.10 Prep list and member labels — UC-32 to UC-35 *(proposed, 2026-07-29)*

| UC | Actor | Precondition | Main flow | Alternates and errors | Result |
|---|---|---|---|---|---|
| **UC-32** Add a prep item | Editor+ | I am on the trip | 1. Open the timeline 2. Add to "Cần chuẩn bị" with a title 3. Optionally give it an estimated cost and attach it to an activity | Title required, everything else optional. A viewer sees the list but cannot add | The group can see what still has to happen before departure |
| **UC-33** Claim or assign an item | Member | An item exists | 1. Tap "Nhận việc này" on an unclaimed item, or the organizer assigns someone | An item may stay unclaimed indefinitely — that is the signal, not an error | Nobody assumes someone else is handling it |
| **UC-34** Tick an item off | Editor+ | An item exists | 1. Tick it 2. If it had an estimated cost, offer to log the real amount as an expense (Phase 2) | Ticking never creates an expense on its own: the real price differs from the estimate, and someone has to say who paid | The list shrinks; money reaches the budget only when a human confirms it |
| **UC-35** Label myself | Member | I am on the trip | 1. Open Members 2. Add free-text labels to my own row — "Food", "Đặt xe" | The organizer can label anyone. Labels are decoration: they grant nothing and restrict nothing | Everyone knows who is looking after what without asking |

### 6.11 Overview — UC-36 to UC-38 *(proposed, 2026-07-29)*

The problem being solved is stated plainly because it is easy to lose: **a timeline is a list of intentions, and it only changes when somebody edits it.** Open the app today and next week and it looks identical. There is no sense of time passing, of other people being present, or of progress. Overview exists to carry exactly the things the other views structurally cannot.

| UC | Actor | Precondition | Main flow | Alternates and errors | Result |
|---|---|---|---|---|---|
| **UC-36** See a trip at a glance | Member | I am on the trip | 1. Open the trip 2. Land on Overview: days until departure, who is coming, how many days have anything planned, how much is still `idea` | A trip with no dates shows no countdown, not a broken one. A trip of one shows progress without the social half | I know where we stand without reading the whole timeline |
| **UC-37** See what changed | Member | The trip has history | 1. Read the recent list on Overview: who added what, who joined, when | Derived from `created_at`/`created_by`, so it shows additions and joins but **not** deletions or status changes — an honest partial list, not a claim of a full audit | The trip feels inhabited rather than static |
| **UC-38** See what needs me | Member | I have trips | 1. Open the dashboard 2. The nearest trip is the loud one, with a countdown and anything waiting on me 3. Past trips fold away | With no upcoming trip the dashboard stays as it is today | I open the app and immediately know what to do |

**A gap this design has already hit.** `trip_members.attendance` is `NOT NULL DEFAULT 'going'`, so *"hasn't answered yet"* does not exist — everyone counts as going the moment they join. That is the single strongest nudge Overview could carry ("1 person hasn't replied") and it is currently unrepresentable. Making it real means a nullable attendance or a fourth state, plus deciding what an unanswered member counts as in an expense split (F6). Not a blocker for the rest of Overview, but do not design the screen around a number that cannot be computed.

**These four are a sketch.** UC-32 to UC-34 belong with Phase 2 because the payoff is the bridge into the budget; UC-35 is small enough to land in Phase 1 whenever Members is next touched. The one thing to hold on to: **UC-35 labels are not roles.** Permissions stay owner/editor/viewer, and the UI must keep the two visually apart or someone will hand out "Planner" thinking it grants edit rights.

---

## 7. Success Metrics

| Metric | Question | Target signal | Source |
|---|---|---|---|
| Trips created | Do people start? | Real groups create real trips | `trips` |
| Members per trip | Is it a group tool? | Average above 2 accepted members | `trip_members` |
| Activities per trip | Is planning happening here? | Trips have a filled-out timeline | `activities` |
| Expenses per trip | Is money the hook? | Several expenses per active trip | `expenses` |
| Return visits by non-organizers | Valuable beyond the organizer? | Members open the trip more than once | `trip_members.last_seen_at` |
| Qualitative feedback | Why people stay or leave | Direct quotes from testers | Conversations |

Measured with plain SQL over our own tables. No analytics tool in v1.

---

## 8. Assumptions and Constraints

| Type | Statement | If it proves false |
|---|---|---|
| Assumption | Users are often on mobile | Layouts need rework |
| Assumption | Groups are 2–10 people | Settlement UI and equal-split defaults need rethinking |
| Assumption | One person willingly organizes | Ownership transfer moves into scope |
| Assumption | A single trip currency is acceptable | Multi-currency and FX move into scope |
| Constraint | Solo developer, learning project | Scope stays lean, phases ship one at a time |
| Constraint | Low or zero budget | Free tiers only |
| Constraint | No real payments | Settlement stays informational |

---

## 9. Risks

| ID | Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|---|
| R1 | Adoption needs the whole group | High | High | Public read-only view works without sign-up (UC-30) |
| R2 | Scope creep | High | Medium | Thinnest lovable version per pillar, phased |
| R3 | Competing with free spreadsheets | Medium | High | Win on money and group clarity |
| R4 | Low engagement from non-organizers | Medium | Medium | Prioritize member and viewer experience |
| R5 | A UI bug leaks another group's trip | High | Low | Authorization in Postgres (RLS), not the app layer |
| R6 | Wrong money math destroys trust | High | Low | Deterministic rounding, hand-checked before Phase 2 ships |

---

## 10. Requirements

| ID | Requirement | Feature | Use cases |
|---|---|---|---|
| BR1 | Users can create an account and sign in | F1 | UC-01, UC-02 |
| BR2 | An organizer can create and manage a trip | F2 | UC-03 to UC-06 |
| BR3 | An organizer can invite members and assign roles | F3 | UC-07 to UC-13 |
| BR4 | Members can view and, per role, edit a day-by-day timeline | F4 | UC-14 to UC-18 |
| BR5 | Members can add places tied to a map | F5 | UC-19 to UC-21 |
| BR6 | Members can log shared expenses and see who owes whom | F6 | UC-22 to UC-26 |
| BR7 | Members can express preferences on activities | F7 | UC-27, UC-28 |
| BR8 | A trip can be shared as a clean read-only view | F8 | UC-29, UC-30 |
| BR9 | Members see each other's changes without refreshing | F9 | UC-31 |
| BR10 | A group can track what still needs buying or preparing, and who has it | F10 | UC-32 to UC-34 |
| BR11 | Members can say what they are looking after, without it changing what they may do | F11 | UC-35 |
| BR12 | A trip shows life — time, people and change — not just the plan | F12 | UC-36 to UC-38 |

---

## 11. Decisions

| # | Decision | Why | Affects |
|---|---|---|---|
| D1 | Shared view is public by link, no login | Reach; mitigates R1 | UC-29, UC-30 |
| D2 | Single currency per trip | Avoids FX complexity | UC-22 |
| D3 | Invitations are link-only | Matches group-chat behaviour, no email service | UC-07, UC-08 |
| D4 | Accounts only in expense splits | Simpler model and settlement | UC-23 |
| D5 | Removing a member preserves their money records | Balances must stay correct | UC-11, UC-13 |
| D6 | No ownership transfer in v1 | Rare in small groups | UC-10, UC-13 |
| D7 | Metrics via SQL over our own tables | Validation scale | §7 |

Open question, answered by usage: what is the smallest set of features that makes a group choose this over their group chat?

---

## 12. Glossary

| Term | Meaning |
|---|---|
| Trip | Top-level container for everything |
| Day | One date in the trip range, auto-generated |
| Activity | An item on a day's timeline; the join point of all four views |
| Place | A map pin, linkable to activities |
| Expense / Share | A cost someone paid / one person's portion of it |
| Balance | What you paid minus what you owe |
| Settlement | The minimal set of payments that clears all balances |
| Organizer / owner | Product name / system role for the trip creator |
| Guest | Someone without an account viewing a public share link |
| RLS | Row-Level Security, access rules enforced by Postgres |
