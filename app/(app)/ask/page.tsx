import { ComingSoon } from "@/components/common/coming-soon";
import { BRAND } from "@/lib/brand";

export const metadata = { title: `Ask ${BRAND.assistantName}` };

export default function AskPage() {
  return (
    <ComingSoon title={`Ask ${BRAND.assistantName}`} milestone="M6">
      Questions about shipping, customs, duty, buying from China and selling online in Ghana, answered with sources.
    </ComingSoon>
  );
}
