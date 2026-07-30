/**
 * Pushes docs/GoGoTravel-Scope.csv into a Google Sheet, overwriting the tab
 * completely so the Sheet always mirrors the CSV exactly — there is no
 * cell-by-cell merge, unlike sheets-reporter.ts (which protects manual
 * "Actual Result" notes). Formatting (column widths, header style, Status/
 * Priority colors, module zebra-banding) is reapplied from scratch every run
 * too, so it can't drift or duplicate across runs. This sheet is meant to be
 * edited only by triggering this script again after the CSV changes, never
 * by a background process.
 *
 * Usage: node scripts/sync-scope-sheet.mjs
 * Requires (in frontend/.env.local):
 *   GOOGLE_SCOPE_SHEET_ID           - the spreadsheet ID to write to
 *   GOOGLE_SERVICE_ACCOUNT_KEY_FILE - same credential sheets-reporter.ts uses
 * The target spreadsheet must be created by a human account (a service
 * account has no Drive storage of its own) and shared with the service
 * account's client_email as Editor before this can write to it.
 */
import { JWT } from "google-auth-library";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = resolve(__dirname, "..");
const REPO_ROOT = resolve(FRONTEND_ROOT, "..");
const CSV_PATH = resolve(REPO_ROOT, "docs/GoGoTravel-Scope.csv");
const TAB_NAME = "Scope";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

for (const file of [".env.local"]) {
  const path = resolve(FRONTEND_ROOT, file);
  try {
    process.loadEnvFile(path);
  } catch {
    // .env.local is optional; CI would supply these as real env vars instead.
  }
}

/** Minimal RFC 4180 parser: handles quoted fields with embedded commas. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Forward-fills grouped columns (Phase, Module, Feature) so every Sheet row is self-contained. */
function forwardFill(rows, columns) {
  const carry = new Array(columns.length).fill("");
  return rows.map((row) => {
    const filled = [...row];
    for (const col of columns) {
      if (filled[col]) carry[col] = filled[col];
      else filled[col] = carry[col];
    }
    return filled;
  });
}

/**
 * Column positions, by name.
 *
 * These used to be bare numbers scattered through the formatting code, and
 * inserting Phase at the front silently shifted Status and Priority so the
 * colored chips landed on the wrong columns. Naming them means the next
 * insertion is a one-line change here.
 */
const COL = {
  phase: 0,
  module: 1,
  feature: 2,
  sub: 3,
  status: 4,
  priority: 5,
  effort: 6,
  depends: 7,
  uc: 8,
  verified: 9,
  notes: 10,
};

const COLUMN_WIDTHS = [110, 140, 160, 300, 130, 80, 70, 190, 90, 150, 340];
const WRAP_COLUMNS = [COL.sub, COL.depends, COL.notes];
const FONT_FAMILY = "Inter";
const BODY_FONT_SIZE = 11;
const HEADER_FONT_SIZE = 11;

const STATUS_STYLE = {
  "Done": { bg: rgb("#DCEFE3"), fg: rgb("#137333"), bold: true },
  "Not started": { bg: rgb("#F1F3F4"), fg: rgb("#5F6368"), bold: false },
  "Built not wired": { bg: rgb("#FFF3CD"), fg: rgb("#8A6100"), bold: true },
  "Partially blocked": { bg: rgb("#FDE7E7"), fg: rgb("#B31412"), bold: true },
  "Blocked": { bg: rgb("#FAD2CF"), fg: rgb("#A50E0E"), bold: true },
  // Distinct from "Not started", which means agreed but unbuilt. "Proposed"
  // means the design is still an argument — read the Notes before building it.
  "Proposed": { bg: rgb("#E8E0FA"), fg: rgb("#5B2E9D"), bold: false },
};

const PRIORITY_STYLE = {
  Must: { bold: true, italic: false },
  Should: { bold: false, italic: false },
  Could: { bold: false, italic: true },
};

const MODULE_BANDS = [rgb("#FFFFFF"), rgb("#F5F7FA")];

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}

/** Contiguous [start, end) row ranges (0-based within data rows) sharing the same value in `col`. */
function groupRanges(rows, col) {
  const ranges = [];
  let start = 0;
  for (let i = 1; i <= rows.length; i++) {
    if (i === rows.length || rows[i][col] !== rows[start][col]) {
      ranges.push({ start, end: i });
      start = i;
    }
  }
  return ranges;
}

async function getSheetId(client, spreadsheetId, title) {
  const payload = await request(
    client,
    `${SHEETS_API}/${spreadsheetId}?fields=sheets.properties`,
  );
  const match = payload.sheets?.find((s) => s.properties?.title === title);
  if (!match) throw new Error(`No tab named '${title}' in this spreadsheet`);
  return match.properties.sheetId;
}

/** Builds the batchUpdate requests that make the tab readable: freeze, filter, widths, colors. */
function buildFormatRequests(sheetId, header, filled) {
  const numRows = filled.length + 1; // + header
  const numCols = header.length;
  const requests = [];

  requests.push({
    updateSheetProperties: {
      properties: { sheetId, gridProperties: { frozenRowCount: 1 } },
      fields: "gridProperties.frozenRowCount",
    },
  });

  requests.push({
    setBasicFilter: {
      filter: {
        range: { sheetId, startRowIndex: 0, endRowIndex: numRows, startColumnIndex: 0, endColumnIndex: numCols },
      },
    },
  });

  COLUMN_WIDTHS.forEach((pixelSize, index) => {
    requests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: "COLUMNS", startIndex: index, endIndex: index + 1 },
        properties: { pixelSize },
        fields: "pixelSize",
      },
    });
  });

  // Header: bold white text on a dark background, centered.
  requests.push({
    repeatCell: {
      range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: numCols },
      cell: {
        userEnteredFormat: {
          backgroundColor: rgb("#1F2937"),
          textFormat: { bold: true, foregroundColor: rgb("#FFFFFF"), fontSize: HEADER_FONT_SIZE, fontFamily: FONT_FAMILY },
          horizontalAlignment: "CENTER",
          verticalAlignment: "MIDDLE",
          wrapStrategy: "WRAP",
        },
      },
      fields: "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)",
    },
  });

  // Base style for every data cell: top-aligned, readable size. Wrapping only on the two long columns.
  requests.push({
    repeatCell: {
      range: { sheetId, startRowIndex: 1, endRowIndex: numRows, startColumnIndex: 0, endColumnIndex: numCols },
      cell: {
        userEnteredFormat: {
          verticalAlignment: "TOP",
          textFormat: { fontSize: BODY_FONT_SIZE, fontFamily: FONT_FAMILY },
          wrapStrategy: "CLIP",
        },
      },
      fields: "userEnteredFormat(verticalAlignment,textFormat.fontSize,textFormat.fontFamily,wrapStrategy)",
    },
  });
  for (const col of WRAP_COLUMNS) {
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: 1, endRowIndex: numRows, startColumnIndex: col, endColumnIndex: col + 1 },
        cell: { userEnteredFormat: { wrapStrategy: "WRAP" } },
        fields: "userEnteredFormat.wrapStrategy",
      },
    });
  }

  // Zebra-band by Phase, not by module and not by row: the question this sheet
  // exists to answer is "what is in Phase 1", so the phases are what should
  // read as blocks.
  groupRanges(filled, COL.phase).forEach(({ start, end }, index) => {
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: start + 1, endRowIndex: end + 1, startColumnIndex: 0, endColumnIndex: numCols },
        cell: { userEnteredFormat: { backgroundColor: MODULE_BANDS[index % MODULE_BANDS.length] } },
        fields: "userEnteredFormat.backgroundColor",
      },
    });
  });

  // Status column: a colored, bold chip per state so "what's done" scans at a glance.
  filled.forEach((row, i) => {
    const style = STATUS_STYLE[row[COL.status]];
    if (!style) return;
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: i + 1, endRowIndex: i + 2, startColumnIndex: COL.status, endColumnIndex: COL.status + 1 },
        cell: {
          userEnteredFormat: {
            backgroundColor: style.bg,
            textFormat: { bold: style.bold, foregroundColor: style.fg, fontSize: BODY_FONT_SIZE, fontFamily: FONT_FAMILY },
            horizontalAlignment: "CENTER",
          },
        },
        fields: "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)",
      },
    });
  });

  // Priority column: Must stands out bold, Could recedes in italic gray.
  filled.forEach((row, i) => {
    const style = PRIORITY_STYLE[row[COL.priority]];
    if (!style) return;
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: i + 1, endRowIndex: i + 2, startColumnIndex: COL.priority, endColumnIndex: COL.priority + 1 },
        cell: {
          userEnteredFormat: {
            textFormat: {
              bold: style.bold,
              italic: style.italic,
              foregroundColor: style.italic ? rgb("#80868B") : undefined,
              fontSize: BODY_FONT_SIZE,
              fontFamily: FONT_FAMILY,
            },
            horizontalAlignment: "CENTER",
          },
        },
        fields: "userEnteredFormat(textFormat,horizontalAlignment)",
      },
    });
  });

  // Effort column: centered so S/M/L reads as a column of sizes. Deliberately
  // uncolored — coloring it would compete with Status for the same glance, and
  // Status is the one people scan for.
  requests.push({
    repeatCell: {
      range: { sheetId, startRowIndex: 1, endRowIndex: numRows, startColumnIndex: COL.effort, endColumnIndex: COL.effort + 1 },
      cell: { userEnteredFormat: { horizontalAlignment: "CENTER" } },
      fields: "userEnteredFormat.horizontalAlignment",
    },
  });

  // Thin borders over the whole table so it reads as a grid, not a value dump.
  requests.push({
    updateBorders: {
      range: { sheetId, startRowIndex: 0, endRowIndex: numRows, startColumnIndex: 0, endColumnIndex: numCols },
      top: { style: "SOLID", color: rgb("#D0D3D6") },
      bottom: { style: "SOLID", color: rgb("#D0D3D6") },
      left: { style: "SOLID", color: rgb("#D0D3D6") },
      right: { style: "SOLID", color: rgb("#D0D3D6") },
      innerHorizontal: { style: "SOLID", color: rgb("#E8EAED") },
      innerVertical: { style: "SOLID", color: rgb("#E8EAED") },
    },
  });

  return requests;
}

function authorize() {
  const keyFile =
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE ??
    process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!keyFile) {
    throw new Error(
      "GOOGLE_SERVICE_ACCOUNT_KEY_FILE is not set in frontend/.env.local",
    );
  }
  const raw = readFileSync(resolve(FRONTEND_ROOT, keyFile), "utf8");
  const key = JSON.parse(raw);
  return new JWT({ email: key.client_email, key: key.private_key, scopes: SCOPES });
}

async function request(client, url, init = {}) {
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
    throw new Error(`${response.status} ${response.statusText} - ${body.slice(0, 300)}`);
  }
  return response.json();
}

async function main() {
  const spreadsheetId = process.env.GOOGLE_SCOPE_SHEET_ID;
  if (!spreadsheetId) {
    console.error(
      "Set GOOGLE_SCOPE_SHEET_ID in frontend/.env.local to the target spreadsheet's ID first.",
    );
    process.exit(1);
  }

  const raw = readFileSync(CSV_PATH, "utf8");
  const allRows = parseCsv(raw).filter((row) => row.some((cell) => cell !== ""));
  const [, header, ...dataRows] = allRows; // row 0 is the "GoGoTravel" title row from the CSV
  const filled = forwardFill(dataRows, [COL.phase, COL.module, COL.feature]);

  const client = authorize();
  const encodedTab = encodeURIComponent(`'${TAB_NAME}'`);

  // Clear the tab first so a shrinking CSV doesn't leave stale trailing rows.
  await request(
    client,
    `${SHEETS_API}/${spreadsheetId}/values/${encodedTab}:clear`,
    { method: "POST", body: JSON.stringify({}) },
  );

  await request(
    client,
    `${SHEETS_API}/${spreadsheetId}/values/${encodedTab}!A1?valueInputOption=RAW`,
    { method: "PUT", body: JSON.stringify({ values: [header, ...filled] }) },
  );

  const sheetId = await getSheetId(client, spreadsheetId, TAB_NAME);
  const requests = buildFormatRequests(sheetId, header, filled);
  requests.push({
    autoResizeDimensions: {
      dimensions: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: filled.length + 1 },
    },
  });
  await request(client, `${SHEETS_API}/${spreadsheetId}:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ requests }),
  });

  console.log(`Wrote ${filled.length} row(s) to '${TAB_NAME}' in spreadsheet ${spreadsheetId}, formatted.`);
}

main().catch((error) => {
  console.error(`Sync failed: ${error.message}`);
  process.exit(1);
});
