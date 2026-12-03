/* ------------------------------------------------------------------------------------------
 * Account emails (confirm address, reset password), sent with Resend's REST API.
 * Needs RESEND_API_KEY and MEMBER_EMAIL_FROM (an address on a domain verified in Resend).
 * ------------------------------------------------------------------------------------------ */

function hasResend() {
  return Boolean(process.env.RESEND_API_KEY && process.env.MEMBER_EMAIL_FROM);
}

/** Local development without Resend prints the email to the server log instead of sending it. */
function logOnly() {
  return !hasResend() && process.env.NODE_ENV === "development";
}

export function hasEmail() {
  return hasResend() || logOnly();
}

/** The site's own address for email links: MEMBER_SITE_URL, else the host the browser asked for. */
export function siteOrigin(request: Request) {
  const configured = process.env.MEMBER_SITE_URL;
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? url.host;
  const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

async function send(to: string, subject: string, text: string) {
  if (logOnly()) {
    console.info(`[account email, not sent: no RESEND_API_KEY]\nTo: ${to}\nSubject: ${subject}\n\n${text}`);
    return;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.MEMBER_EMAIL_FROM, to: [to], subject, text }),
  });
  if (!response.ok) {
    throw new Error(`Resend ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
}

export function sendVerifyEmail(to: string, name: string, link: string) {
  return send(
    to,
    "Confirm your Cumulus account",
    [
      `Hello ${name},`,
      "",
      "Confirm your email to finish creating your Cumulus account, so your Weather Skill chats follow you on every device:",
      "",
      link,
      "",
      "The link works once and expires in 24 hours. If you did not sign up, you can ignore this email.",
      "",
      "Cumulus",
    ].join("\n"),
  );
}

export function sendResetEmail(to: string, name: string, link: string) {
  return send(
    to,
    "Reset your Cumulus password",
    [
      `Hello ${name},`,
      "",
      "Someone asked to reset the password for your Cumulus account. To choose a new one, open:",
      "",
      link,
      "",
      "The link works once and expires in 1 hour. If this was not you, ignore this email; your password stays the same.",
      "",
      "Cumulus",
    ].join("\n"),
  );
}
