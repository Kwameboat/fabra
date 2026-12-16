import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { formatPhone } from "@/lib/phone";
import { signOut } from "./actions";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const user = await requireUser("/profile");
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Profile</h1>
      <Card className="space-y-1">
        <p className="text-sm text-muted-foreground">Signed in as</p>
        <p className="text-lg font-semibold">{formatPhone(user.phone)}</p>
        <p className="text-sm text-muted-foreground">WhatsApp updates: {user.whatsappOptIn ? "on" : "off"}</p>
      </Card>
      <Card>
        <p className="text-sm text-muted-foreground">
          Addresses, WhatsApp settings, data export and account deletion arrive in milestone M3.
        </p>
      </Card>
      <form action={signOut}>
        <Button type="submit" variant="outline" className="w-full">
          Sign out
        </Button>
      </form>
    </section>
  );
}
