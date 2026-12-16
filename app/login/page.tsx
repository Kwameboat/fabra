import { Card } from "@/components/ui/card";
import { safeNext } from "@/lib/auth/login-schema";
import { SendCodeForm } from "./send-code-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Sign in or create an account</h1>
      <Card>
        <SendCodeForm next={safeNext(next)} />
      </Card>
    </section>
  );
}
