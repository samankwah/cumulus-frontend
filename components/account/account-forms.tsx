"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";

import { Field } from "@/components/admin/fields";
import { Icon } from "@/components/admin/icons";
import { PasswordInput } from "@/components/admin/login-form";
import { Button } from "@/components/admin/ui";

/* ------------------------------------------------------------------------------------------
 * Public members' account forms (sign up, sign in, confirm email, reset password). They reuse the
 * admin form pieces for the look, but post to /api/account, never to /api/admin.
 * ------------------------------------------------------------------------------------------ */

const MIN_PASSWORD = 10;
/** Where people land after signing in: the map, with the Weather Skill panel open. */
export const AFTER_SIGN_IN = "/?ask=1";

async function post(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: { error?: string; code?: string } }> {
  try {
    const response = await fetch(`/api/account/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "No connection. Check your internet and try again." } };
  }
}

function Banner({ tone, children }: { tone: "danger" | "success" | "info"; children: ReactNode }) {
  return (
    <div className={`adm-banner tone-${tone}`} role={tone === "danger" ? "alert" : "status"} style={{ marginBottom: 0 }}>
      <Icon name={tone === "danger" ? "alert" : tone === "success" ? "check" : "info"} size={18} />
      <span>{children}</span>
    </div>
  );
}

function EmailField({ value, onChange, autoFocus }: { value: string; onChange: (value: string) => void; autoFocus?: boolean }) {
  return (
    <Field label="Email">
      {({ id }) => (
        <input
          id={id}
          className="adm-input"
          type="email"
          autoComplete="email"
          autoFocus={autoFocus}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

function Submit({ busy, children, busyText }: { busy: boolean; children: ReactNode; busyText: string }) {
  return (
    <Button type="submit" variant="primary" loading={busy} style={{ width: "100%", height: 40 }}>
      {busy ? busyText : children}
    </Button>
  );
}

export function SignUpForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo) {
    return <CheckEmail email={sentTo} />;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || !email.trim()) {
      setError("Enter your name and email");
      return;
    }
    if (password.length < MIN_PASSWORD) {
      setError(`Use a password of at least ${MIN_PASSWORD} characters`);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await post("signup", { name, email, password });
    setBusy(false);
    if (result.ok) {
      setSentTo(email.trim());
    } else {
      setError(result.data.error ?? "Could not create the account");
    }
  }

  return (
    <form noValidate className="adm-stack" onSubmit={submit}>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Field label="Name">
        {({ id }) => (
          <input
            id={id}
            className="adm-input"
            autoComplete="name"
            autoFocus
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
      <EmailField value={email} onChange={setEmail} />
      <PasswordInput
        label="Password"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        help={`At least ${MIN_PASSWORD} characters`}
      />
      <Submit busy={busy} busyText="Creating account…">
        Create account
      </Submit>
    </form>
  );
}

/** After sign-up (or a sign-in before confirming): where the email went, and a resend button. */
export function CheckEmail({ email }: { email: string }) {
  const [state, setState] = useState<"idle" | "busy" | "sent" | string>("idle");
  return (
    <div className="adm-stack">
      <Banner tone="success">
        We sent a confirmation link to <strong>{email}</strong>. Open it to finish creating your account.
      </Banner>
      <p className="adm-muted" style={{ margin: 0, fontSize: 14 }}>
        Not there? Check your spam folder. The link expires in 24 hours.
      </p>
      {state === "sent" ? (
        <Banner tone="info">A new link is on its way.</Banner>
      ) : state !== "idle" && state !== "busy" ? (
        <Banner tone="danger">{state}</Banner>
      ) : null}
      <Button
        loading={state === "busy"}
        style={{ width: "100%", height: 40 }}
        onClick={async () => {
          setState("busy");
          const result = await post("resend-verify", { email });
          setState(result.ok ? "sent" : result.data.error ?? "Could not send the email");
        }}
      >
        Send the link again
      </Button>
    </div>
  );
}

export function SignInForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  if (unverified) {
    return <CheckEmail email={email.trim()} />;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!email.trim() || !password) {
      setError("Enter your email and password");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await post("login", { email, password });
    if (result.ok) {
      window.location.assign(next);
      return;
    }
    setBusy(false);
    if (result.data.code === "unverified") {
      setUnverified(true);
      return;
    }
    setError(result.data.error ?? "Could not sign in");
    setPassword("");
    passwordRef.current?.focus();
  }

  return (
    <form noValidate className="adm-stack" onSubmit={submit}>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <EmailField value={email} onChange={setEmail} autoFocus />
      <PasswordInput label="Password" value={password} onChange={setPassword} autoComplete="current-password" inputRef={passwordRef} />
      <Submit busy={busy} busyText="Signing in…">
        Sign in
      </Submit>
      <p style={{ margin: 0, fontSize: 14, textAlign: "right" }}>
        <Link href="/account/forgot">Forgot your password?</Link>
      </p>
    </form>
  );
}

/** Opened from the email link. The token is only used when the person clicks (mail scanners open links too). */
export function VerifyEmail({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!token) {
    return <Banner tone="danger">This link is not complete. Open it again from the email.</Banner>;
  }
  return (
    <div className="adm-stack">
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Button
        variant="primary"
        loading={busy}
        style={{ width: "100%", height: 40 }}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const result = await post("verify", { token });
          if (result.ok) {
            window.location.assign(AFTER_SIGN_IN);
            return;
          }
          setBusy(false);
          setError(result.data.error ?? "Could not confirm your email");
        }}
      >
        Confirm my email
      </Button>
    </div>
  );
}

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <Banner tone="success">
        If <strong>{email.trim()}</strong> has a Cumulus account, a reset link is on its way. It expires in 1 hour.
      </Banner>
    );
  }

  return (
    <form
      noValidate
      className="adm-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!email.trim()) {
          setError("Enter your email");
          return;
        }
        setBusy(true);
        setError(null);
        const result = await post("forgot", { email });
        setBusy(false);
        if (result.ok) setSent(true);
        else setError(result.data.error ?? "Could not send the email");
      }}
    >
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <EmailField value={email} onChange={setEmail} autoFocus />
      <Submit busy={busy} busyText="Sending…">
        Email me a reset link
      </Submit>
    </form>
  );
}

/** Who is signed in, sign out, and delete the account (after re-entering the password). */
export function AccountSettings({ name, email }: { name: string; email: string }) {
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="adm-stack">
      <p style={{ margin: 0, fontSize: 14 }}>
        Signed in as <strong>{name}</strong> ({email}).
      </p>
      <p style={{ margin: 0, fontSize: 14 }}>
        <Link href="/account/forgot">Change your password</Link> (we email you a link).
      </p>
      <Button
        style={{ width: "100%", height: 40 }}
        onClick={async () => {
          await post("logout", {});
          window.location.assign("/");
        }}
      >
        Sign out
      </Button>
      {deleting ? (
        <form
          noValidate
          className="adm-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError(null);
            const result = await post("delete", { password });
            if (result.ok) {
              window.location.assign("/");
              return;
            }
            setBusy(false);
            setError(result.data.error ?? "Could not delete the account");
          }}
        >
          <Banner tone="danger">
            This deletes your account and your list of chats. It can&apos;t be undone. Enter your password to confirm.
          </Banner>
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <PasswordInput label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
          <Button type="submit" variant="danger-solid" loading={busy} style={{ width: "100%", height: 40 }}>
            Delete my account
          </Button>
        </form>
      ) : (
        <Button variant="danger" style={{ width: "100%", height: 40 }} onClick={() => setDeleting(true)}>
          Delete account…
        </Button>
      )}
    </div>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!token) {
    return <Banner tone="danger">This link is not complete. Open it again from the email.</Banner>;
  }
  return (
    <form
      noValidate
      className="adm-stack"
      onSubmit={async (event) => {
        event.preventDefault();
        if (password.length < MIN_PASSWORD) {
          setError(`Use at least ${MIN_PASSWORD} characters`);
          return;
        }
        setBusy(true);
        setError(null);
        const result = await post("reset", { token, password });
        if (result.ok) {
          window.location.assign(AFTER_SIGN_IN);
          return;
        }
        setBusy(false);
        setError(result.data.error ?? "Could not set the password");
      }}
    >
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <PasswordInput
        label="New password"
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
        help={`At least ${MIN_PASSWORD} characters. This signs you out on your other devices.`}
      />
      <Submit busy={busy} busyText="Saving…">
        Set new password
      </Submit>
    </form>
  );
}
