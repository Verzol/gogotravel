import "server-only";

import QRCode from "qrcode";

/**
 * Drawing a QR, on the server, into an inline SVG.
 *
 * Server-side for two reasons. The encoder is a few tens of kilobytes that no
 * browser needs to download to look at a budget; and the thing being encoded is
 * somebody's bank account, which has no business being handed to a client that
 * did not ask for it — the settlement list already knows who is owed, but only
 * the person paying needs the account behind it, and only as pixels.
 *
 * An SVG rather than a data-URI PNG so it stays sharp when a phone is held up
 * to another phone, which is the actual usage.
 *
 * Returns null instead of throwing. A QR is a convenience on one row of one
 * panel; an encoder that cannot encode should cost that row its picture and
 * nothing else.
 */
export async function renderQrSvg(payload: string): Promise<string | null> {
  try {
    const svg = await QRCode.toString(payload, {
      type: "svg",
      errorCorrectionLevel: "M",
      margin: 1,
      color: { dark: "#000000ff", light: "#00000000" },
    });

    // The encoder only emits literal colours, so the black is swapped for
    // `currentColor` afterwards. Without this the code is black-on-transparent
    // and turns into an unscannable smudge in dark mode; with it, the wrapper's
    // text colour drives it and both themes come out right.
    return svg.replace(/#000000ff/gi, "currentColor");
  } catch {
    return null;
  }
}
