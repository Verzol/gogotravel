/**
 * Writes Playwright results back into the Google Sheet built from
 * docs/05-Test-Plan.md, so the sheet stays the single record of what has
 * actually been run without anyone retyping a status.
 *
 * How a test row is found: the test title must carry its ID from the plan —
 * `test('TC-B01 creating a trip generates one day per date', ...)`. The ID is
 * matched against column A of the relevant tab, so rows may be reordered,
 * sorted or filtered in Sheets without breaking anything. Columns are resolved
 * by header name for the same reason; only the header text is load-bearing.
 *
 * Manual prose is protected. An `Actual Result` cell is overwritten only when
 * it is empty or was written by this reporter (marked with the AUTO prefix), so
 * a human's triage note survives every subsequent run.
 *
 * Absent credentials are not an error — the reporter warns and returns, so a
 * developer without the service account key still gets a normal local run.
 */
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { JWT } from "google-auth-library";
import { readFileSync } from "node:fs";

const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

/** Marks a cell as machine-written, so we know we may overwrite it later. */
const AUTO = "[auto]";

/**
 * Matches TC-A01, REG-07, E2E-3 anywhere in a test title — **all** of them.
 * One spec may legitimately cover several rows ("REG-03 / REG-07 the account
 * menu opens…"); reading only the first left the others stuck on Not Run,
 * which reads as "never tried" rather than "covered".
 */
const ID_PATTERN = /\b(TC-[A-Z]\d{2}|REG-\d{2}|E2E-\d)\b/g;

type Verdict = "Pass" | "Fail" | "Blocked" | "Skipped";

/** Worst verdict wins when one ID runs under several projects. */
const SEVERITY: Record<Verdict, number> = {
  Fail: 3,
  Blocked: 2,
  Skipped: 1,
  Pass: 0,
};

/** Which tab an ID belongs to, and what its ID column is called there. */
function tabFor(id: string): { sheet: string; idHeader: string } {
  if (id.startsWith("REG-")) return { sheet: "Regression", idHeader: "ID" };
  if (id.startsWith("E2E-")) return { sheet: "E2E Scenarios", idHeader: "ID" };
  return { sheet: "Test Cases", idHeader: "Test ID" };
}

function verdictOf(result: TestResult, test: TestCase): Verdict {
  switch (result.status) {
    case "passed":
      return "Pass";
    case "failed":
    case "timedOut":
      return "Fail";
    case "interrupted":
      return "Blocked";
    case "skipped":
      // A `fixme` is a feature that is not built yet — Blocked says that more
      // honestly than Skipped, which reads as "we chose not to run it".
      // It must be read off the annotations: test.fixme() leaves expectedStatus
      // alone (it is test.fail() that sets "failed"), so checking that instead
      // silently reports every unbuilt feature as merely skipped.
      return test.annotations.some((a) => a.type === "fixme")
        ? "Blocked"
        : "Skipped";
    default:
      return "Skipped";
  }
}

function stripAnsi(text: string): string {
  // Playwright colourises error messages; the codes are noise inside a cell.
  return text.replace(/\u001b\[[0-9;]*m/g, "");
}

function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function a1(sheet: string, col: number, row: number): string {
  return `'${sheet.replace(/'/g, "''")}'!${columnLetter(col)}${row}`;
}

type Outcome = {
  verdict: Verdict;
  detail: string;
  durationMs: number;
};

type ValueRange = { range: string; values: string[][] };

export default class SheetsReporter implements Reporter {
  private outcomes = new Map<string, Outcome>();
  private enabled = true;
  private spreadsheetId = "";
  private runLabel = process.env.CI ? "Playwright (CI)" : "Playwright (local)";

  printsToStdio(): boolean {
    return true;
  }

  onBegin(): void {
    this.spreadsheetId = process.env.GOOGLE_SHEETS_ID ?? "";
    if (process.env.SHEETS_WRITEBACK === "0") {
      this.enabled = false;
      return;
    }
    if (!this.spreadsheetId) {
      this.enabled = false;
      console.warn(
        "[sheets] GOOGLE_SHEETS_ID is not set — results will not be written back.",
      );
    }
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const ids = [...new Set(
      [...test.title.matchAll(ID_PATTERN)].map((match) => match[1]),
    )];
    if (ids.length === 0) return;

    // Retries: only the final attempt counts.
    if (result.retry < (test.results.length - 1)) return;

    const verdict = verdictOf(result, test);
    const project = test.parent.project()?.name ?? "unknown";
    const detail =
      verdict === "Fail"
        ? stripAnsi(result.error?.message ?? "Failed with no error message")
            .split("\n")
            .slice(0, 6)
            .join("\n")
            .slice(0, 900)
        : verdict === "Blocked"
          ? "Not runnable yet — the spec is a fixme placeholder."
          : verdict === "Skipped"
            ? "Skipped by a condition in the spec (missing fixture or credentials)."
            : `Passed (${project}, ${(result.duration / 1000).toFixed(1)}s)`;

    for (const id of ids) {
      const previous = this.outcomes.get(id);
      if (previous && SEVERITY[previous.verdict] >= SEVERITY[verdict]) continue;
      this.outcomes.set(id, { verdict, detail, durationMs: result.duration });
    }
  }

  async onEnd(): Promise<void> {
    if (!this.enabled || this.outcomes.size === 0) return;

    let client: JWT;
    try {
      client = this.authorize();
    } catch (error) {
      console.warn(`[sheets] Skipping writeback: ${(error as Error).message}`);
      return;
    }

    try {
      const updates = await this.buildUpdates(client);
      if (updates.length === 0) {
        console.warn("[sheets] No matching rows found — nothing written.");
        return;
      }
      await this.request(client, `${SHEETS_API}/${this.spreadsheetId}/values:batchUpdate`, {
        method: "POST",
        body: JSON.stringify({ valueInputOption: "RAW", data: updates }),
      });
      const ids = [...this.outcomes.keys()].sort();
      console.log(
        `[sheets] Wrote ${this.outcomes.size} result(s): ${ids.join(", ")}`,
      );
    } catch (error) {
      // A reporting failure must never change the exit code of the suite —
      // a red build should mean a red test, not a bad Google token.
      console.warn(`[sheets] Writeback failed: ${(error as Error).message}`);
    }
  }

  /** Service account key from a file locally, or inline JSON from a CI secret. */
  private authorize(): JWT {
    const inline = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
    const keyFile =
      process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE ??
      process.env.GOOGLE_APPLICATION_CREDENTIALS;

    let raw: string;
    if (inline) {
      // Base64 survives GitHub secrets and shell quoting more reliably than
      // raw JSON with embedded newlines in the private key.
      raw = inline.trim().startsWith("{")
        ? inline
        : Buffer.from(inline, "base64").toString("utf8");
    } else if (keyFile) {
      raw = readFileSync(keyFile, "utf8");
    } else {
      throw new Error(
        "no credentials (set GOOGLE_SERVICE_ACCOUNT_KEY_FILE or GOOGLE_SERVICE_ACCOUNT_JSON)",
      );
    }

    const key = JSON.parse(raw) as { client_email: string; private_key: string };
    return new JWT({
      email: key.client_email,
      key: key.private_key,
      scopes: SCOPES,
    });
  }

  private async request(
    client: JWT,
    url: string,
    init: RequestInit = {},
  ): Promise<Record<string, unknown>> {
    const { token } = await client.getAccessToken();
    const response = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`${response.status} ${response.statusText} — ${body.slice(0, 300)}`);
    }
    return (await response.json()) as Record<string, unknown>;
  }

  private async buildUpdates(client: JWT): Promise<ValueRange[]> {
    const today = new Date().toISOString().slice(0, 10);
    const byTab = new Map<string, string[]>();
    for (const id of this.outcomes.keys()) {
      const { sheet } = tabFor(id);
      byTab.set(sheet, [...(byTab.get(sheet) ?? []), id]);
    }

    const updates: ValueRange[] = [];

    for (const [sheet, ids] of byTab) {
      const encoded = encodeURIComponent(`'${sheet}'!A1:Z500`);
      const payload = await this.request(
        client,
        `${SHEETS_API}/${this.spreadsheetId}/values/${encoded}`,
      );
      const grid = (payload.values as string[][] | undefined) ?? [];
      if (grid.length === 0) continue;

      const headers = grid[0].map((h) => (h ?? "").trim());
      const col = (name: string) => headers.indexOf(name);

      const { idHeader } = tabFor(ids[0]);
      const idCol = col(idHeader) === -1 ? 0 : col(idHeader);
      const resultCol = col("Result");
      const actualCol = col("Actual Result");
      const dateCol = col("Date Run");
      const byCol = col("Tested By");

      if (resultCol === -1) {
        console.warn(`[sheets] '${sheet}' has no "Result" column — skipped.`);
        continue;
      }

      // Row numbers are 1-based and row 1 is the header.
      const rowOf = new Map<string, number>();
      grid.forEach((row, index) => {
        const value = (row[idCol] ?? "").trim();
        if (value) rowOf.set(value, index + 1);
      });

      for (const id of ids) {
        const row = rowOf.get(id);
        const outcome = this.outcomes.get(id);
        if (!row || !outcome) {
          if (!row) console.warn(`[sheets] ${id} is not a row in '${sheet}' — skipped.`);
          continue;
        }

        updates.push({ range: a1(sheet, resultCol, row), values: [[outcome.verdict]] });

        if (actualCol !== -1) {
          const existing = (grid[row - 1]?.[actualCol] ?? "").trim();
          const mayOverwrite = existing === "" || existing.startsWith(AUTO);
          if (mayOverwrite) {
            updates.push({
              range: a1(sheet, actualCol, row),
              values: [[`${AUTO} ${outcome.detail}`]],
            });
          }
        }
        if (dateCol !== -1) {
          updates.push({ range: a1(sheet, dateCol, row), values: [[today]] });
        }
        if (byCol !== -1) {
          updates.push({ range: a1(sheet, byCol, row), values: [[this.runLabel]] });
        }
      }
    }

    return updates;
  }
}
