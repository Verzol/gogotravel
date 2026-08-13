# -*- coding: utf-8 -*-
"""Delete trips left behind on the test accounts by failed Playwright runs.

Why this exists: `deleteTrip` in tests/support/fixtures.ts is best-effort and
swallows its errors on purpose — cleanup is a courtesy and must never turn a
green test red. The cost is that every run which dies mid-spec leaks a trip,
and after a few red runs the dashboard of the owner test account is mostly
rubble. That matters more than it sounds: TC-B20 asserts which trip *leads* the
dashboard, so junk fixtures are not only ugly, they are in the way.

Safety, in order of how much it matters:

  * It only ever touches the three E2E accounts from frontend/.env.local. It
    cannot see, let alone delete, a real user's trip — it authenticates as those
    accounts and RLS does the rest.
  * It only deletes trips whose name is in FIXTURE_NAMES below, which is the
    exact set of strings the specs pass to createTrip(). Anything else is left
    alone and reported, so a real trip that happens to live on a test account
    survives.
  * It prints what it would do and asks before doing it. Pass --yes to skip the
    prompt, and --dry-run to only ever look.

Usage:
    python scripts/clean-test-trips.py            # list, then ask
    python scripts/clean-test-trips.py --dry-run  # list and stop
    python scripts/clean-test-trips.py --yes      # no prompt

Keep FIXTURE_NAMES in step with the specs: a name added to a spec and not to
this list becomes a leak nobody notices.
"""
import argparse
import io
import json
import os
import sys
import urllib.error
import urllib.request

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))

# Which database this points at is now a real question, not a constant.
# Development runs against the local stack (.env.local) while CI still runs
# against the cloud project, whose values are parked in .env.cloud — so
# "clean the test trips" is ambiguous unless the file is named.
#
# The default stays .env.local, because that is what every other tool in the
# repo reads. GOGO_ENV_FILE is how you reach the other one:
#
#     GOGO_ENV_FILE=.env.cloud python scripts/clean-test-trips.py
#
# Worth knowing why this exists rather than swapping the two files by hand:
# a hand-swap that dies between the two `mv`s leaves .env.local holding the
# cloud values, and the next `npm run dev` then quietly writes to production.
ENV_NAME = os.environ.get("GOGO_ENV_FILE", ".env.local")
ENV_PATH = os.path.join(SCRIPT_DIR, "..", "frontend", ENV_NAME)

# Every name passed to createTrip()/createTripFixture() across the suite.
# Sorted by spec so the next person can diff it against the source quickly.
FIXTURE_NAMES = {
    # tests/e2e/trips.spec.ts
    "Lisbon", "Backwards", "Before rename", "After rename", "Extend me",
    "Shorten empty", "Shorten planned", "Save anyway", "Editor cannot settle",
    "Dashboard card", "Dashboard lead", "Countdown lead", "Already home",
    "Overview landing",
    # tests/e2e/timeline.spec.ts
    "Viewer read-only", "Full activity", "Status change", "Editing",
    "Drag reorder", "Drag across days", "Pool capture", "Pool move",
    "Time picker", "Overlap",
    # tests/e2e/members.spec.ts
    "Roster", "Own row", "Own row guard", "Invite link", "Signed-out join",
    "Revoked invite", "Revoke keeps row", "Reopen link", "Role change",
    "Remove member", "Attendance", "Leave trip", "Organizer cannot leave",
    "Invite panel gate",
    # tests/e2e/budget.spec.ts
    # Missing until 2026-08-05, which is a leak that was doing real damage:
    # TC-B02 asserts which trip *leads* the dashboard, so every abandoned budget
    # fixture made it likelier to fail, and it failed the way overload does.
    "Budget basics", "Custom split", "Edit expense", "Delete expense",
    "Equal split", "Viewer expense", "Quick add", "Draft expense",
    "Drag category", "Refile category", "Common fund",
    "Budget target", "Ledger filter", "Not coming",
    "Paid up", "Everyone except", "Category bands", "Deposits", "Estimate",
    "Export", "Category breakdown", "Plan per head", "Closing time",
    "Line items", "Line items priced", "Row notes", "Amount cell",
    "Split the pot",
    # Retired the same day it was added, when the composer was cut back.
    "Composer",
    # Retired names, kept so a run that leaked one before the board changed
    # axis still gets cleaned up. Safe to drop once the accounts are clear.
    "Day strip", "Drag day",
    # tests/e2e/states-a11y.spec.ts
    "States", "A11y",
}

ROLES = ("owner", "editor", "viewer")


def read_env(path):
    env = {}
    if not os.path.exists(path):
        sys.exit(f"No {path}. Run scripts/seed-test-accounts.py first.")
    for line in io.open(path, encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            env[k] = v.strip().strip('"')
    return env


def request(url, headers, method="GET"):
    req = urllib.request.Request(url, headers=headers, method=method)
    with urllib.request.urlopen(req) as response:
        body = response.read()
    return json.loads(body) if body else None


def delete_trip(base, headers, trip_id):
    """Delete one trip and report how many rows it actually removed.

    `Prefer: return=representation` matters more than it looks. A DELETE that
    matches nothing is a 204 exactly like a DELETE that removed a row, so
    without this the script cheerfully reports "deleted" for rows RLS refused
    to show it, or for rows a previous cascade already took. Asking for the
    deleted rows back turns that into a number we can trust.
    """
    deleted = request(
        f"{base}/rest/v1/trips?id=eq.{trip_id}",
        {**headers, "Prefer": "return=representation"},
        method="DELETE",
    )
    return len(deleted or [])


def sign_in(base, anon, email, password):
    req = urllib.request.Request(
        f"{base}/auth/v1/token?grant_type=password",
        data=json.dumps({"email": email, "password": password}).encode(),
        headers={"apikey": anon, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req) as response:
        return json.load(response)["access_token"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--yes", action="store_true", help="do not prompt")
    parser.add_argument("--dry-run", action="store_true", help="only list")
    args = parser.parse_args()

    env = read_env(ENV_PATH)
    base = env.get("NEXT_PUBLIC_SUPABASE_URL")
    anon = env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")
    if not base or not anon:
        sys.exit("NEXT_PUBLIC_SUPABASE_URL / ANON_KEY missing from .env.local.")

    doomed = []
    for role in ROLES:
        email = env.get(f"E2E_{role.upper()}_EMAIL")
        password = env.get(f"E2E_{role.upper()}_PASSWORD")
        if not email or not password:
            print(f"{role:7} no credentials — skipped")
            continue
        try:
            token = sign_in(base, anon, email, password)
        except urllib.error.HTTPError as error:
            print(f"{role:7} cannot sign in ({error.code}) — skipped")
            continue

        headers = {"apikey": anon, "Authorization": f"Bearer {token}"}
        trips = request(f"{base}/rest/v1/trips?select=id,name,start_date", headers) or []
        for trip in trips:
            match = trip["name"] in FIXTURE_NAMES
            print(f"{role:7} {'FIXTURE' if match else 'KEEP   '} {trip['name']}")
            if match:
                doomed.append((role, headers, trip))

    if not doomed:
        print("\nNothing to clean.")
        return

    print(f"\n{len(doomed)} fixture trip(s) would be deleted.")
    if args.dry_run:
        return
    if not args.yes:
        if input("Delete them? [y/N] ").strip().lower() not in ("y", "yes"):
            print("Left alone.")
            return

    removed = 0
    for role, headers, trip in doomed:
        try:
            count = delete_trip(base, headers, trip["id"])
        except urllib.error.HTTPError as error:
            print(f"failed   {role:7} {trip['name']}: {error.code}")
            continue

        if count:
            removed += count
            print(f"deleted  {role:7} {trip['name']}")
        else:
            # Two innocent ways to land here, and neither is a problem: the
            # owner's delete already cascaded this away before the non-owner's
            # turn, or RLS simply will not let this account delete it.
            print(f"no-op    {role:7} {trip['name']} (already gone, or not yours to delete)")

    print(f"\n{removed} trip(s) actually removed.")


if __name__ == "__main__":
    main()
