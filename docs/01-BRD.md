# Business Requirements Document (BRD)
### GoGoTravel — Collaborative Group Trip Planner

| | |
|---|---|
| **Document** | Business Requirements Document |
| **Product** | GoGoTravel |
| **Version** | 0.2 |
| **Author** | Project owner |
| **Last updated** | 2026-07-27 |
| **Status** | Approved for build (v1) |

> **What this doc is:** the *why* and *what* at a business level — the problem, who it's for, goals, scope, and how we'll know it worked. It intentionally avoids feature detail (see the PRD) and technical design (see the Architecture doc).

---

## 1. Executive Summary

GoGoTravel is a web app that helps groups of friends and families plan trips together. Instead of scattering plans across group chats, spreadsheets, and map bookmarks, GoGoTravel gives a group **one shared place** to build a trip: a day-by-day timeline, places to visit on a map, shared cost tracking with automatic splitting, and lightweight group decision-making.

The core value is **alignment**: everyone in the group understands what the trip is, when things happen, and what they'll pay — without the endless back-and-forth.

This first version is being built as a **real but validation-focused product**: the goal is to get real groups to try it and learn what they actually value before investing in depth.

---

## 2. Problem Statement

Planning a group trip today is fragmented and stressful:

- **Plans live in too many places** — group chat, a shared spreadsheet, Google Maps bookmarks, screenshots of bookings.
- **No single source of truth** — people ask "wait, what are we doing on Saturday?" repeatedly.
- **Money is awkward** — someone fronts costs; reconciling "who owes whom" after the trip is tedious and causes friction.
- **Decisions stall** — "what does everyone want to do?" produces silence or chaos in the group chat.
- **Non-organizers are in the dark** — usually one person does all the planning and the rest don't have a clear view.

Existing tools each solve only part of this: spreadsheets are flexible but ugly and manual; TripIt organizes bookings but doesn't help you *plan*; Wanderlog is the closest competitor but group cost-splitting and decision-making aren't its strength; Splitwise handles money but knows nothing about the itinerary.

**The gap:** no tool makes a group trip's *timeline, places, and money* feel like one coherent, shared thing.

---

## 3. Goals & Objectives

### Business goals
- **G1.** Validate that groups will adopt a dedicated trip-planning tool over chat + spreadsheets.
- **G2.** Learn which of the four pillars (timeline, places, cost, group decisions) drives the most engagement.
- **G3.** Build a foundation that can grow into a real product if validation succeeds.

### Product objectives
- **O1.** Let one organizer create a trip and invite their group in under 5 minutes.
- **O2.** Give every member a clear, mobile-friendly view of the whole trip.
- **O3.** Track shared expenses and answer "who owes whom" automatically.
- **O4.** Replace the "what should we do?" group-chat spiral with in-app decisions.

---

## 4. Scope

### In scope (v1)
- User accounts and authentication
- Creating and managing trips
- Inviting members with roles (organizer / editor / viewer) via shareable invite links
- Day-by-day timeline of activities
- Places to visit shown on a map
- Shared expense tracking with per-person splitting
- Lightweight group decisions (voting / comments on activities)
- A clean read-only shared view of a trip

### Out of scope (v1 — explicitly deferred)
- Booking flights/hotels or any real payments/transactions
- AI-generated itineraries
- Native mobile apps (web is mobile-responsive instead)
- Real-time travel-time/route optimization
- Currency conversion at live FX rates (single trip currency for v1)
- Offline mode
- Integrations (Google Calendar, email booking parsing, etc.)
- Email-delivered invitations (v1 uses shareable invite links; no email-sending service)
- Expense participants without accounts ("ghost" members) — everyone in a split must be a signed-up trip member

> Out-of-scope items are candidates for later phases, not rejections.

---

## 5. Stakeholders & Users

| Role | Description | Primary needs |
|---|---|---|
| **Trip Organizer** | The person who creates the trip and does most planning | Fast setup, control, ability to invite others |
| **Group Member (editor)** | Friends/family who help plan | Add ideas, vote, log expenses |
| **Group Member (viewer)** | Attendees who just want clarity | See the plan, know their share |
| **Product owner (you)** | Building & validating | Ship fast, learn from real usage |

**Primary persona:** *"The Organizer"* — one motivated person planning a trip for a group of 3–8 friends or family members.

---

## 6. Success Metrics

For a validation-stage product, focus on engagement over revenue:

| Metric | What it tells us | Target signal |
|---|---|---|
| Trips created | Do people start? | Real groups create real trips |
| Members invited per trip | Is it actually used as a *group* tool? | Avg > 2 accepted members |
| Activities added per trip | Is planning happening in-app? | Trips have a filled-out timeline |
| Expenses logged per trip | Is the money feature used? | Multiple expenses per active trip |
| Return visits by non-organizers | Is it valuable beyond the organizer? | Members open the trip more than once |
| Qualitative feedback | *Why* people love/leave | Direct quotes from testers |

**How measured (v1):** all quantitative metrics are SQL queries against our own tables (trips, trip_members, activities, expenses) — no analytics tool at validation scale. "Return visits" is tracked via a lightweight `last_seen_at` timestamp updated when a member opens a trip. Revisit (e.g. PostHog) only if funnel/drop-off insight becomes necessary.

---

## 7. Assumptions & Constraints

**Assumptions**
- Users have smartphones and will often view trips on mobile.
- Groups are small (typically 2–10 people).
- One person is usually willing to be the organizer.
- A single trip currency is acceptable for v1.

**Constraints**
- Built by a solo developer for learning; scope must stay lean.
- Low/zero budget — prefer free tiers of managed services.
- No handling of real payments (keeps legal/compliance scope out).

---

## 8. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Group adoption is hard (whole group must join) | High | Make the shared read-only view work *without* forcing sign-up |
| Feature scope creep ("make all of it magical") | High | Ship thinnest lovable version of each pillar first |
| Competing with free spreadsheets | Medium | Win on the money + group-clarity experience |
| Low engagement from non-organizers | Medium | Prioritize the member/viewer experience, not just the editor |

---

## 9. High-Level Requirements

These are business-level requirements; the PRD breaks them into features and acceptance criteria.

- **BR1.** Users can create an account and sign in.
- **BR2.** An organizer can create a trip with basic details (name, destination, dates).
- **BR3.** An organizer can invite members and assign roles.
- **BR4.** Members can view and (per role) edit a day-by-day timeline.
- **BR5.** Members can add places tied to a map.
- **BR6.** Members can log shared expenses and see who owes whom.
- **BR7.** Members can express preferences on activities (vote/comment).
- **BR8.** A trip can be shared as a clean read-only view.

---

## 10. Decisions & Open Questions

**Resolved (2026-07-27):**
- Shared view is **public-by-link** (no login required) — maximizes reach; mitigates the "whole group must join" risk (§8).
- **Single currency per trip** for v1 — confirmed.
- **Invitations are link-only** in v1 (no email sending) — matches how groups communicate (paste in group chat) and avoids an email-service dependency.
- **Accounts only** in expense splits — no ghost members in v1; the public share view covers passive participants.
- **Removing a member preserves their financial records** — access is revoked but their expenses/shares remain so balances stay correct.
- **Metrics are measured with SQL** against our own database (see §6) — no analytics tool in v1.

**Still open (validation questions, answered by usage):**
- What's the smallest set of features that makes a group *choose this over their group chat*?

---

*Next documents: **02-PRD.md** (features & user stories) and **03-Architecture.md** (technical design).*
