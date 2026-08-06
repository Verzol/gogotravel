/**
 * The QR that ends a transfer.
 *
 * Settling up in Vietnam finishes with a bank transfer, and the friction is
 * retyping an account number off somebody's screenshot. A VietQR code carries
 * the bank, the account, the amount and the note, so the payer scans it and
 * confirms.
 *
 * **Everything here is a pure string builder.** No API, no key, no account of
 * ours anywhere in the path, and — this is the point — the account number never
 * leaves our own server for a third party's. There is a hosted image service
 * that would draw these for us by putting the account number in a URL; that is
 * exactly what this avoids.
 *
 * The format is EMVCo's merchant QR, which NAPAS profiles for VietQR. Each
 * field is `ID(2) + LENGTH(2) + VALUE`, nestable, and the whole string is
 * closed by a CRC16 computed over itself including its own `6304` header. A
 * single wrong length byte makes a banking app reject the code outright, so
 * `field()` below counts the value itself and there is no way to pass a length
 * in.
 */

/** Payload Format Indicator — "01", the only version there has been. */
const FORMAT_INDICATOR = "01";

/**
 * Point of Initiation. "12" is dynamic: this code carries an amount and is
 * meant to be scanned once. "11" would be a reusable code with no amount, which
 * is not what settling a specific debt is.
 */
const DYNAMIC = "12";

/** NAPAS's registered identifier inside the merchant account field. */
const NAPAS_GUID = "A000000727";

/** Transfer to an account number, rather than to a card number (QRIBFTTC). */
const SERVICE_TO_ACCOUNT = "QRIBFTTA";

/** ISO 4217 numeric for VND. The only currency VietQR speaks. */
const VND_NUMERIC = "704";

const COUNTRY = "VN";

/**
 * One TLV field. The length is measured, never supplied.
 *
 * Measured in characters rather than bytes because every value that reaches
 * here is ASCII — bank BINs and account numbers are digits, and `sanitise`
 * below strips a note down to the same. A UTF-8 note would need a byte count
 * and would also be rejected by most banking apps, so it is not accepted.
 */
function field(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, "0")}${value}`;
}

/**
 * CRC16-CCITT (polynomial 0x1021, seed 0xFFFF), upper-case hex, four digits.
 *
 * Computed across the whole payload *including* the trailing "6304", which is
 * why that header is appended before this runs rather than after.
 */
function crc16(input: string): string {
  let crc = 0xffff;

  for (let i = 0; i < input.length; i += 1) {
    crc ^= input.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }

  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/**
 * What a banking app will accept in the transfer note: letters, digits and
 * spaces. Anything else is dropped rather than escaped, because a note is a
 * convenience and a rejected QR is not.
 */
function sanitise(note: string): string {
  return note
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50);
}

export type VietQrRequest = {
  /** The bank's 6-digit BIN — Vietcombank is 970436, not "VCB". */
  bankBin: string;
  accountNumber: string;
  /** Integer hundredths, as everything else in this codebase. */
  amountCents: number;
  note?: string;
};

/**
 * The payload string for a VietQR code, or null when it cannot be built.
 *
 * Null rather than a throw: a missing or malformed account number is a normal
 * state — most people will never fill one in — and the caller's answer is to
 * draw no QR, not to fail a page.
 */
export function vietQrPayload({
  bankBin,
  accountNumber,
  amountCents,
  note,
}: VietQrRequest): string | null {
  const bin = bankBin.trim();
  const account = accountNumber.replace(/\s+/g, "");

  if (!/^\d{6}$/.test(bin)) return null;
  if (!/^[A-Za-z0-9]{4,19}$/.test(account)) return null;
  if (!Number.isInteger(amountCents) || amountCents <= 0) return null;

  // VND is a zero-decimal currency, so the major unit is what goes in the
  // payload — a decimal point here is rejected. This is the one place the
  // "money is hundredths" storage rule meets a currency that has none; see the
  // known limit recorded on 20260804090000_phase2_expenses.sql.
  const amount = String(Math.round(amountCents / 100));

  const beneficiary =
    field("00", NAPAS_GUID) +
    field("01", field("00", bin) + field("01", account)) +
    field("02", SERVICE_TO_ACCOUNT);

  const cleanNote = note ? sanitise(note) : "";

  const body =
    field("00", FORMAT_INDICATOR) +
    field("01", DYNAMIC) +
    field("38", beneficiary) +
    field("53", VND_NUMERIC) +
    field("54", amount) +
    field("58", COUNTRY) +
    (cleanNote ? field("62", field("08", cleanNote)) : "");

  const withCrcHeader = `${body}6304`;
  return withCrcHeader + crc16(withCrcHeader);
}

/**
 * The banks worth offering in a dropdown, by BIN.
 *
 * Not a table and not exhaustive: it is a convenience list for the field, and
 * the column behind it is free text precisely so a bank missing from here can
 * still be typed in. NAPAS publishes the full list; copying it in full would be
 * a maintenance promise nobody made.
 */
export const VIETNAM_BANKS: { bin: string; name: string }[] = [
  { bin: "970436", name: "Vietcombank" },
  { bin: "970415", name: "VietinBank" },
  { bin: "970418", name: "BIDV" },
  { bin: "970405", name: "Agribank" },
  { bin: "970422", name: "MB Bank" },
  { bin: "970407", name: "Techcombank" },
  { bin: "970416", name: "ACB" },
  { bin: "970432", name: "VPBank" },
  { bin: "970423", name: "TPBank" },
  { bin: "970403", name: "Sacombank" },
  { bin: "970443", name: "SHB" },
  { bin: "970441", name: "VIB" },
  { bin: "970426", name: "MSB" },
  { bin: "970454", name: "VietCapital Bank" },
  { bin: "963388", name: "Timo" },
  { bin: "546034", name: "Cake by VPBank" },
];

/** The name for a BIN, or the BIN itself when it is one we do not list. */
export function bankName(bin: string): string {
  return VIETNAM_BANKS.find((bank) => bank.bin === bin)?.name ?? bin;
}
