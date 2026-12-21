import QRCode from "qrcode";
import { ActionForm, field } from "@/components/admin/action-form";
import { PageTitle } from "@/components/admin/table";
import { Card } from "@/components/ui/card";
import { requireStaff } from "@/lib/auth/session";
import { getTotpStatus, pendingTotpSetup } from "@/lib/auth/totp";
import { confirmSetupAction, disableAction, startSetupAction } from "./actions";

export const metadata = { title: "Sign-in security" };

function CodeField() {
  return (
    <label className="grid gap-1 text-sm">
      6-digit code from the app
      <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required className={`${field} w-40 tracking-widest`} />
    </label>
  );
}

export default async function SecurityPage() {
  const user = await requireStaff();
  const status = await getTotpStatus(user.id);
  const pending = status === "pending" ? await pendingTotpSetup(user.id, user.phone) : null;
  const qr = pending ? await QRCode.toDataURL(pending.uri, { margin: 1, width: 220 }) : null;

  return (
    <div className="max-w-xl space-y-4">
      <PageTitle>Sign-in security</PageTitle>
      <Card className="space-y-3 p-4">
        <h2 className="font-semibold">Authenticator app</h2>
        <p className="text-sm text-muted-foreground">
          Sign in to FaBraH with a code from Google Authenticator, Microsoft Authenticator or Authy, so you don&apos;t need a WhatsApp code. On the
          login page, type your number, tap Send code, then type the code your authenticator app shows.
        </p>

        {status === "on" ? (
          <>
            <p className="text-sm font-medium text-green-700">On for {user.phone}.</p>
            <details className="text-sm">
              <summary className="cursor-pointer">Remove it (lost or new phone)</summary>
              <ActionForm action={disableAction} submit="Remove authenticator" variant="outline" className="mt-2">
                <CodeField />
              </ActionForm>
            </details>
          </>
        ) : null}

        {status === "off" ? (
          <ActionForm action={startSetupAction} submit="Set up authenticator app" />
        ) : null}

        {pending && qr ? (
          <div className="space-y-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              <li>Install Google Authenticator (or Microsoft Authenticator, Authy) on your phone.</li>
              <li>In the app tap +, then Scan a QR code, and scan this. On the phone itself, tap the link below instead.</li>
              <li>Type the 6-digit code the app shows to finish.</li>
            </ol>
            {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
            <img src={qr} alt="QR code for your authenticator app" width={220} height={220} className="rounded-lg border bg-white" />
            <p className="text-sm">
              <a href={pending.uri} className="underline">
                Open in authenticator app
              </a>
              {" · "}or type this key: <code className="break-all rounded bg-secondary px-1">{pending.secret.match(/.{1,4}/g)?.join(" ")}</code>
            </p>
            <ActionForm action={confirmSetupAction} submit="Turn on">
              <CodeField />
            </ActionForm>
            <ActionForm action={startSetupAction} submit="Start again with a new QR code" variant="outline" />
          </div>
        ) : null}
      </Card>
      <p className="text-xs text-muted-foreground">
        Locked out? In Coolify, the FaBraH Terminal command <code>pnpm admin:access &lt;number&gt; --reset-authenticator</code> removes it.
      </p>
    </div>
  );
}
