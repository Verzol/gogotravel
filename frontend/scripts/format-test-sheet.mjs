/**
 * Applies the same visual style as sync-scope-sheet.mjs (dark header, frozen
 * row, colored Result chips, grouped zebra banding, thin grid borders) to the
 * Test Plan Google Sheet — but formatting only. This sheet's *values* are
 * owned by tests/reporters/sheets-reporter.ts, which writes real pass/fail
 * results after every Playwright run; this script must never write, clear,
 * or reorder a cell value, only read them to know row counts and colors.
 *
 * Usage: node scripts/format-test-sheet.mjs
 * Requires (in frontend/.env.local):
 *   GOOGLE_SHEETS_ID                - same spreadsheet sheets-reporter.ts writes to
 *   GOOGLE_SERVICE_ACCOUNT_KEY_FILE - same credential sheets-reporter.ts uses
 */
import { JWT } from "google-auth-library";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = resolve(__dirname, "..");
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

process.loadEnvFile(resolve(FRONTEND_ROOT, ".env.local"));

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}

const HEADER_BG = rgb("#1F2937");
const HEADER_FG = rgb("#FFFFFF");
const BAND_A = rgb("#FFFFFF");
const BAND_B = rgb("#F5F7FA");
const BORDER_OUTER = rgb("#D0D3D6");
const BORDER_INNER = rgb("#E8EAED");
const FONT_FAMILY = "Inter";
const HEADER_FONT_SIZE = 10;
const BODY_FONT_SIZE = 10;

// Same palette family as sync-scope-sheet.mjs, extended with Fail and Not Run.
const RESULT_STYLE = {
  "Pass": { bg: rgb("#DCEFE3"), fg: rgb("#137333"), bold: true, italic: false },
  "Fail": { bg: rgb("#FAD2CF"), fg: rgb("#A50E0E"), bold: true, italic: false },
  "Blocked": { bg: rgb("#FFF3CD"), fg: rgb("#8A6100"), bold: true, italic: false },
  "Skipped": { bg: rgb("#F1F3F4"), fg: rgb("#5F6368"), bold: false, italic: false },
  "Not Run": { bg: rgb("#EEF1F3"), fg: rgb("#5F6368"), bold: false, italic: true },
};

const DEFAULT_WIDTH = 120;

/** One entry per tab. `table` tabs get the full treatment; `doc` tabs get a lighter touch. */
const TABS = [
  {
    title: "Test Cases",
    kind: "table",
    resultCol: "Result",
    groupCol: "Suite",
    freezeCols: 1,
    widths: {
      "Test ID": 90, "Suite": 190, "Feature": 60, "AC / UC Ref": 110, "Title": 260,
      "Priority": 60, "Type": 60, "Automatable": 90, "Precondition": 200,
      "Test Steps": 260, "Test Data / Input": 200, "Expected Result": 260,
      "Actual Result": 240, "Result": 90, "Build Status": 100,
      "Playwright Spec": 170, "Defect / Notes": 220, "Tested By": 110, "Date Run": 95,
    },
    wrapCols: ["Precondition", "Test Steps", "Test Data / Input", "Expected Result", "Actual Result", "Defect / Notes"],
  },
  {
    title: "E2E Scenarios",
    kind: "table",
    resultCol: "Result",
    groupCol: null,
    freezeCols: 1,
    widths: {
      "ID": 70, "Scenario": 220, "Steps": 340, "Expected Result": 260,
      "Covers": 150, "Actual Result": 240, "Result": 90, "Build Status": 120, "Notes": 260,
    },
    wrapCols: ["Scenario", "Steps", "Expected Result", "Actual Result", "Notes"],
  },
  {
    title: "Regression",
    kind: "table",
    resultCol: "Result",
    groupCol: null,
    freezeCols: 1,
    widths: {
      "ID": 70, "What broke": 260, "How to catch it returning": 260,
      "Expected Result": 220, "Actual Result": 240, "Result": 90, "Status": 150, "Date Run": 95,
    },
    wrapCols: ["What broke", "How to catch it returning", "Expected Result", "Actual Result"],
  },
  {
    title: "Not Testable Yet",
    kind: "table",
    resultCol: null,
    groupCol: null,
    freezeCols: 0,
    widths: { "Area": 120, "Feature": 320, "Blocked by": 200 },
    wrapCols: ["Feature", "Blocked by"],
  },
  { title: "Environment", kind: "doc", widths: { "Item": 180, "Value": 640 } },
  { title: "README", kind: "doc", widths: { "Item": 180, "Value": 750 } },
];

async function request(client, url, init = {}) {
  const { token } = await client.getAccessToken();
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${response.status} ${response.statusText} - ${body.slice(0, 300)}`);
  }
  return response.json();
}

function authorize() {
  const keyFile = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE ?? process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!keyFile) throw new Error("GOOGLE_SERVICE_ACCOUNT_KEY_FILE is not set in frontend/.env.local");
  const key = JSON.parse(readFileSync(resolve(FRONTEND_ROOT, keyFile), "utf8"));
  return new JWT({ email: key.client_email, key: key.private_key, scopes: SCOPES });
}

async function getValues(client, spreadsheetId, tab) {
  const enc = encodeURIComponent(`'${tab}'!A1:Z2000`);
  const payload = await request(client, `${SHEETS_API}/${spreadsheetId}/values/${enc}`);
  return payload.values ?? [];
}

/** Contiguous [start, end) data-row ranges (0-based within data rows) sharing one value in `col`. */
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

function buildRequests(sheetId, config, header, dataRows) {
  const numCols = header.length;
  const numRows = dataRows.length + 1;
  const requests = [];

  requests.push({
    updateSheetProperties: {
      properties: { sheetId, gridProperties: { frozenRowCount: 1, frozenColumnCount: config.freezeCols ?? 0 } },
      fields: "gridProperties.frozenRowCount,gridProperties.frozenColumnCount",
    },
  });

  const widths = header.map((name) => config.widths[name] ?? DEFAULT_WIDTH);
  widths.forEach((pixelSize, index) => {
    requests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: "COLUMNS", startIndex: index, endIndex: index + 1 },
        properties: { pixelSize },
        fields: "pixelSize",
      },
    });
  });

  requests.push({
    repeatCell: {
      range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: numCols },
      cell: {
        userEnteredFormat: {
          backgroundColor: HEADER_BG,
          textFormat: { bold: true, foregroundColor: HEADER_FG, fontSize: HEADER_FONT_SIZE, fontFamily: FONT_FAMILY },
          horizontalAlignment: "CENTER",
          verticalAlignment: "MIDDLE",
          wrapStrategy: "WRAP",
        },
      },
      fields: "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)",
    },
  });

  if (numRows > 1) {
    requests.push({
      setBasicFilter: {
        filter: { range: { sheetId, startRowIndex: 0, endRowIndex: numRows, startColumnIndex: 0, endColumnIndex: numCols } },
      },
    });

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

    for (const name of config.wrapCols ?? []) {
      const col = header.indexOf(name);
      if (col === -1) continue;
      requests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: 1, endRowIndex: numRows, startColumnIndex: col, endColumnIndex: col + 1 },
          cell: { userEnteredFormat: { wrapStrategy: "WRAP" } },
          fields: "userEnteredFormat.wrapStrategy",
        },
      });
    }

    const groupCol = config.groupCol ? header.indexOf(config.groupCol) : -1;
    const ranges = groupCol !== -1
      ? groupRanges(dataRows, groupCol)
      : dataRows.map((_, i) => ({ start: i, end: i + 1 })); // no natural group -> band every row
    ranges.forEach(({ start, end }, index) => {
      requests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: start + 1, endRowIndex: end + 1, startColumnIndex: 0, endColumnIndex: numCols },
          cell: { userEnteredFormat: { backgroundColor: index % 2 === 0 ? BAND_A : BAND_B } },
          fields: "userEnteredFormat.backgroundColor",
        },
      });
    });

    const resultCol = config.resultCol ? header.indexOf(config.resultCol) : -1;
    if (resultCol !== -1) {
      dataRows.forEach((row, i) => {
        const style = RESULT_STYLE[row[resultCol]];
        if (!style) return;
        requests.push({
          repeatCell: {
            range: { sheetId, startRowIndex: i + 1, endRowIndex: i + 2, startColumnIndex: resultCol, endColumnIndex: resultCol + 1 },
            cell: {
              userEnteredFormat: {
                backgroundColor: style.bg,
                textFormat: {
                  bold: style.bold,
                  italic: style.italic,
                  foregroundColor: style.fg,
                  fontSize: BODY_FONT_SIZE,
                  fontFamily: FONT_FAMILY,
                },
                horizontalAlignment: "CENTER",
              },
            },
            fields: "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)",
          },
        });
      });
    }

    requests.push({
      updateBorders: {
        range: { sheetId, startRowIndex: 0, endRowIndex: numRows, startColumnIndex: 0, endColumnIndex: numCols },
        top: { style: "SOLID", color: BORDER_OUTER },
        bottom: { style: "SOLID", color: BORDER_OUTER },
        left: { style: "SOLID", color: BORDER_OUTER },
        right: { style: "SOLID", color: BORDER_OUTER },
        innerHorizontal: { style: "SOLID", color: BORDER_INNER },
        innerVertical: { style: "SOLID", color: BORDER_INNER },
      },
    });

    requests.push({
      autoResizeDimensions: { dimensions: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: numRows } },
    });
  }

  return requests;
}

/** README/Environment are reference pages, not row-per-item data: bold labels, wrap values, no filter/zebra. */
function buildDocRequests(sheetId, config, rows) {
  const numRows = rows.length;
  const numCols = Math.max(1, ...rows.map((r) => r.length));
  const requests = [];

  const widths = Object.values(config.widths);
  widths.forEach((pixelSize, index) => {
    requests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: "COLUMNS", startIndex: index, endIndex: index + 1 },
        properties: { pixelSize },
        fields: "pixelSize",
      },
    });
  });

  if (numCols > 1) {
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: numRows, startColumnIndex: 0, endColumnIndex: 1 },
        cell: {
          userEnteredFormat: {
            textFormat: { bold: true, fontSize: BODY_FONT_SIZE, fontFamily: FONT_FAMILY },
            verticalAlignment: "TOP",
          },
        },
        fields: "userEnteredFormat(textFormat,verticalAlignment)",
      },
    });
    requests.push({
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: numRows, startColumnIndex: 1, endColumnIndex: numCols },
        cell: {
          userEnteredFormat: {
            textFormat: { fontSize: BODY_FONT_SIZE, fontFamily: FONT_FAMILY },
            wrapStrategy: "WRAP",
            verticalAlignment: "TOP",
          },
        },
        fields: "userEnteredFormat(textFormat,wrapStrategy,verticalAlignment)",
      },
    });
  }

  // Title row (row 1) stands out a little larger, after the column-wide passes above.
  requests.push({
    repeatCell: {
      range: { sheetId, startRowIndex: 0, endRowIndex: Math.min(1, numRows), startColumnIndex: 0, endColumnIndex: numCols },
      cell: {
        userEnteredFormat: {
          textFormat: { bold: true, fontSize: BODY_FONT_SIZE + 2, fontFamily: FONT_FAMILY },
          wrapStrategy: "WRAP",
        },
      },
      fields: "userEnteredFormat(textFormat,wrapStrategy)",
    },
  });

  requests.push({
    autoResizeDimensions: { dimensions: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: numRows } },
  });

  return requests;
}

async function main() {
  const spreadsheetId = process.env.GOOGLE_SHEETS_ID;
  if (!spreadsheetId) {
    console.error("GOOGLE_SHEETS_ID is not set in frontend/.env.local");
    process.exit(1);
  }

  const client = authorize();
  const meta = await request(client, `${SHEETS_API}/${spreadsheetId}?fields=sheets.properties`);
  const sheetIdByTitle = new Map(meta.sheets.map((s) => [s.properties.title, s.properties.sheetId]));

  const allRequests = [];
  for (const config of TABS) {
    const sheetId = sheetIdByTitle.get(config.title);
    if (sheetId === undefined) {
      console.warn(`Tab '${config.title}' not found — skipped.`);
      continue;
    }
    const rows = await getValues(client, spreadsheetId, config.title);
    if (rows.length === 0) continue;

    if (config.kind === "doc") {
      allRequests.push(...buildDocRequests(sheetId, config, rows));
    } else {
      const [header, ...dataRows] = rows;
      allRequests.push(...buildRequests(sheetId, config, header, dataRows));
    }
    console.log(`Queued formatting for '${config.title}' (${rows.length - 1} data row(s)).`);
  }

  await request(client, `${SHEETS_API}/${spreadsheetId}:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ requests: allRequests }),
  });
  console.log(`Applied formatting to ${TABS.length} tab(s).`);
}

main().catch((error) => {
  console.error(`Formatting failed: ${error.message}`);
  process.exit(1);
});
