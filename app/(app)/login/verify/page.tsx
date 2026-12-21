import Link from "next/link";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import { safeNext } from "@/lib/auth/login-schema";
import { formatPhone, toE164 } from "@/lib/phone";
import { VerifyForm } from "./verify-form";

export const metadata = { title: "Enter your code" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ phone?: string; next?: string }> }) {
  const { phone: rawPhone, next } = await searchParams;
  const phone = rawPhone ? toE164(rawPhone) : null;
  if (!phone) redirect("/login");
  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">Enter your code</h1>
      <p className="text-muted-foreground">We sent a code to {formatPhone(phone)} on WhatsApp.</p>
      <Card>
        <VerifyForm phone={phone} next={safeNext(next)} />
      </Card>
      <Link href="/login" className="inline-flex min-h-11 items-center text-sm underline">
        Use a different number or resend
      </Link>
      <p className="text-xs text-muted-foreground">FaBraH staff: you can type the code from your authenticator app instead.</p>
    </section>
  );
}
