import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { listAddresses } from "@/lib/addresses/service";
import { requireUser } from "@/lib/auth/session";
import { creditBalance } from "@/lib/credits/service";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { makeDefaultAddress, setWhatsAppOptIn, signOut } from "./actions";
import { AddAddressForm, DeleteAccountForm, RemoveAddressButton } from "./forms";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireUser("/profile");
  const [addresses, credit] = await Promise.all([listAddresses(user.id), creditBalance(user.id)]);
  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">Profile</h1>
      <Card className="space-y-1">
        <p className="text-sm text-muted-foreground">Signed in as</p>
        <p className="text-lg font-semibold">{formatPhone(user.phone)}</p>
        <p className="text-xs text-muted-foreground">Your WhatsApp number: login codes and order updates come here.</p>
        {credit > 0 ? (
          <p className="text-sm" data-testid="credit-balance">
            FaBraH credit: <strong>{formatMoney(credit)}</strong> (used automatically at checkout if you choose)
          </p>
        ) : null}
        <div className="flex gap-4 text-sm">
          <Link href="/orders" className="underline">
            My orders
          </Link>
          <Link href="/install" className="underline">
            Get the app
          </Link>
          {user.role !== "customer" ? (
            <Link href="/admin" className="font-medium underline">
              Admin
            </Link>
          ) : null}
        </div>
      </Card>

      <Card className="space-y-3">
        <CardTitle>WhatsApp updates</CardTitle>
        <form action={setWhatsAppOptIn} className="space-y-3">
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="optIn" defaultChecked={user.whatsappOptIn} className="mt-0.5 size-5 accent-ink" />
            <span>Send me order updates on WhatsApp (payment, shipping, arrival). Sign-in codes are always sent.</span>
          </label>
          <Button type="submit" variant="outline" size="sm">
            Save
          </Button>
        </form>
      </Card>

      <Card className="space-y-3">
        <CardTitle>Delivery addresses</CardTitle>
        {addresses.length === 0 ? <p className="text-sm text-muted-foreground">No addresses yet. You can also add one at checkout.</p> : null}
        <ul className="space-y-2">
          {addresses.map((a) => (
            <li key={a.id} className="rounded-xl border p-3 text-sm">
              <p className="font-medium">
                {a.label ?? a.city}
                {a.isDefault ? <span className="ml-2 rounded bg-secondary px-1.5 text-xs">default</span> : null}
              </p>
              <p className="text-muted-foreground">{[a.area, a.landmark, a.city, a.region, a.gpsCode].filter(Boolean).join(", ")}</p>
              <p className="text-muted-foreground">{formatPhone(a.phone)}</p>
              <div className="mt-1 flex items-center gap-4">
                {!a.isDefault ? (
                  <form action={makeDefaultAddress}>
                    <input type="hidden" name="id" value={a.id} />
                    <Button type="submit" variant="link" size="sm" className="h-auto px-0">
                      Make default
                    </Button>
                  </form>
                ) : null}
                <RemoveAddressButton id={a.id} />
              </div>
            </li>
          ))}
        </ul>
        <AddAddressForm defaultPhone={formatPhone(user.phone)} />
      </Card>

      <Card className="space-y-3">
        <CardTitle>Your data</CardTitle>
        <p className="text-sm">Download a copy of everything we hold about you.</p>
        <a href="/profile/export" className="text-sm font-medium underline" download>
          Download my data (JSON)
        </a>
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-destructive">Delete my account</summary>
          <div className="mt-3 space-y-2">
            <p>
              We remove your profile and saved addresses. Records of paid orders are kept as the law requires for accounting, without your name or number. You can&apos;t delete
              your account while an order is on its way.
            </p>
            <DeleteAccountForm />
          </div>
        </details>
      </Card>

      <form action={signOut}>
        <Button type="submit" variant="outline" className="w-full">
          Sign out
        </Button>
      </form>
    </section>
  );
}
