# -*- coding: utf-8 -*-
"""Create the three GoGoTravel test accounts and record them in .env.local.

Uses the public signUp endpoint with the anon key, so no privileged secret is
needed. The cloud project has email confirmation ON (mailer_autoconfirm=False),
so each account exists immediately but cannot sign in until its link is opened.

Re-running is safe: an address that already has an account is reported and left
alone, its existing .env.local lines are preserved, and the generated block is
replaced rather than appended twice.

Each developer needs their own three accounts, since a hardcoded alias would
create every teammate's fixtures under one person's inbox. Set E2E_SEED_ALIAS
to your own Gmail local part (the part before @gmail.com) before running this;
it defaults to whoever originally seeded this repo's accounts, which is almost
certainly not you.
"""
import io
import json
import os
import re
import secrets
import string
import urllib.error
import urllib.request

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))

# Accounts are per-database, so which env file this reads decides which
# database gets seeded — and the generated passwords are written back into
# that same file. Default .env.local (the local stack); GOGO_ENV_FILE names
# the other one, the same way clean-test-trips.py does:
#
#     GOGO_ENV_FILE=.env.cloud python scripts/seed-test-accounts.py
ENV_NAME = os.environ.get("GOGO_ENV_FILE", ".env.local")
ENV_PATH = os.path.join(SCRIPT_DIR, "..", "frontend", ENV_NAME)
BASE_ALIAS = os.environ.get("E2E_SEED_ALIAS", "giangtuanminh2703")

# display_name is what handle_new_user() reads out of raw_user_meta_data.
# "Mai Nguyen" on the owner matches the initials TC-A05 expects.
ROLES = [
    ("owner", "Mai Nguyen"),
    ("editor", "Linh Tran"),
    ("viewer", "Binh Pham"),
]


def read_env(path):
    env = {}
    for line in io.open(path, encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def make_password():
    # Alphanumeric only: no quotes, $, # or backslashes to confuse a .env parser
    # or a shell. 24 chars of base62 is ~143 bits.
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(24))


def sign_up(url, key, email, password, display_name):
    body = json.dumps(
        {"email": email, "password": password, "data": {"display_name": display_name}}
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{url}/auth/v1/signup",
        data=body,
        headers={"apikey": key, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req) as response:
            payload = json.load(response)
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")
        try:
            parsed = json.loads(detail)
            message = parsed.get("msg") or parsed.get("error_description") or detail
        except json.JSONDecodeError:
            message = detail
        return "error", message

    # With confirmation on, Supabase returns the user but no session. An address
    # that already has an account comes back with an empty identities list —
    # that is deliberate, so signup cannot be used to enumerate accounts.
    if payload.get("identities") == []:
        return "exists", payload.get("id", "")
    if payload.get("confirmed_at") or payload.get("email_confirmed_at"):
        return "confirmed", payload.get("id", "")
    return "created", payload.get("id", "")


def write_env_block(path, lines, roles_written):
    """Rewrite only the roles this run actually created.

    An earlier version dropped *every* E2E_*_EMAIL/PASSWORD line and wrote back
    only the new ones. Re-running after the first account existed therefore
    deleted the credentials for every role it skipped — the passwords are
    generated here and stored nowhere else, so they were simply gone. Anything
    belonging to a role that was left alone has to survive untouched.
    """
    original = io.open(path, encoding="utf-8").read()
    rewritten = {role.upper() for role in roles_written}

    def is_stale(line):
        match = re.match(r"^\s*E2E_([A-Z]+)_(EMAIL|PASSWORD)\s*=", line)
        return bool(match) and match.group(1) in rewritten

    # Keep every other E2E_ line (user ids, trip/day fixtures, roles skipped
    # this run) — they are learned elsewhere and must not be silently discarded.
    kept = [
        ln
        for ln in original.splitlines()
        if not is_stale(ln)
        and ln.strip() != "# --- Playwright test accounts (generated) ---"
    ]
    while kept and kept[-1].strip() == "":
        kept.pop()

    block = ["", "# --- Playwright test accounts (generated) ---"] + lines
    io.open(path, "w", encoding="utf-8", newline="\n").write(
        "\n".join(kept + block) + "\n"
    )


def main():
    is_default_alias = "E2E_SEED_ALIAS" not in os.environ
    print(f"Seeding accounts as {BASE_ALIAS}+gogo-*@gmail.com", end="")
    print(" (default; set E2E_SEED_ALIAS to use your own inbox)" if is_default_alias else "")
    print()

    env = read_env(ENV_PATH)
    url = env["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
    key = env["NEXT_PUBLIC_SUPABASE_ANON_KEY"]

    env_lines = []
    created_roles = []
    report = []

    for role, display_name in ROLES:
        email = f"{BASE_ALIAS}+gogo-{role}@gmail.com"
        password = make_password()
        status, detail = sign_up(url, key, email, password, display_name)

        if status == "error":
            report.append((role, email, "ERROR", detail))
            continue
        if status == "exists":
            # The password we just generated is NOT the account's password, so
            # writing it would produce a confusing "wrong credentials" failure.
            report.append((role, email, "ALREADY EXISTS", "left alone; env not updated"))
            continue

        env_lines.append(f"E2E_{role.upper()}_EMAIL={email}")
        env_lines.append(f"E2E_{role.upper()}_PASSWORD={password}")
        created_roles.append(role)
        report.append((role, email, status.upper(), display_name))

    if env_lines:
        write_env_block(ENV_PATH, env_lines, created_roles)

    print(f"{'ROLE':<8} {'EMAIL':<44} {'STATUS':<15} DETAIL")
    for row in report:
        print(f"{row[0]:<8} {row[1]:<44} {row[2]:<15} {row[3]}")
    print()
    print("Wrote to .env.local:" if env_lines else "No .env.local changes.")
    for line in env_lines:
        # Never print the password itself into a shared transcript.
        print("  " + (line.split("=")[0] + "=<written>" if "PASSWORD" in line else line))


if __name__ == "__main__":
    main()
