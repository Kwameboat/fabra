import { ComingSoon } from "@/components/common/coming-soon";
import { requireUser } from "@/lib/auth/session";

export const metadata = { title: "My orders" };

export default async function OrdersPage() {
  await requireUser("/orders");
  return (
    <ComingSoon title="My orders" milestone="M3">
      Your orders, status timeline, QC photos and receipts will show here.
    </ComingSoon>
  );
}
