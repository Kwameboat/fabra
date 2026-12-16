import { ShipLanding } from "@/components/ship/ship-landing";

export const metadata = {
  title: "Shipping cost calculator to Ghana",
  description: "Estimate the cost of shipping anything from anywhere to Ghana by air, sea or express courier. Instant price ranges, then book with one tap.",
};

export const dynamic = "force-dynamic";

export default function ShipPage() {
  return <ShipLanding heading="Shipping cost calculator" intro="Ship anything from anywhere to Ghana. Tell us what and where, and get a price range for air, sea and express in seconds." />;
}
