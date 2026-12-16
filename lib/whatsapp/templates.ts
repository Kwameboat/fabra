import { BRAND } from "@/lib/brand";
import type { TemplateComponent } from "./client";

/**
 * Registry of the WhatsApp templates we send (docs/whatsapp-templates.md has the exact text to
 * submit to Meta). Body parameters are positional ({{1}}, {{2}}…). `buttonUrlSuffix` fills a
 * dynamic URL button whose base URL is set in Meta (e.g. https://fabra.example/{{1}}).
 */
export interface TemplateDef {
  name: string;
  category: "utility" | "authentication";
  body: string;
  params: readonly string[];
  /** Label of the URL button, if any; its dynamic part is passed as `buttonUrlSuffix`. */
  button?: string;
}

const T = <const P extends readonly string[]>(name: string, body: string, params: P, button?: string): TemplateDef & { params: P } => ({
  name,
  category: "utility",
  body,
  params,
  button,
});

export const TEMPLATES = {
  payment_confirmed: T(
    "payment_confirmed",
    `Hi! We've received your payment of {{1}} for ${BRAND.name} order {{2}}. We'll buy your items from the seller and keep you posted here. Your receipt: {{3}}`,
    ["amount", "order", "receiptUrl"],
    "View order",
  ),
  order_purchased: T("order_purchased", `Good news: we've bought the items for order {{1}}. The seller will send them to our China warehouse next.`, ["order"], "View order"),
  order_received: T("order_received", `Your items for order {{1}} have arrived at our China warehouse. We'll check them and send you photos.`, ["order"], "View order"),
  qc_ready: T("qc_ready", `We've checked your items for order {{1}}. See the photos here: {{2}}`, ["order", "photosUrl"], "See photos"),
  shipped: T("shipped", `Order {{1}} is on its way to Ghana by {{2}}. Expected in Ghana in about {{3}} days.`, ["order", "method", "days"], "Track order"),
  arrived_ghana: T("arrived_ghana", `Order {{1}} has arrived in Ghana and is going through customs.`, ["order"], "Track order"),
  ready_for_pickup: T("ready_for_pickup", `Order {{1}} is ready for pickup at {{2}}. Bring this message and your phone.`, ["order", "place"], "View order"),
  out_for_delivery: T("out_for_delivery", `Order {{1}} is out for delivery today. The rider will call {{2}}.`, ["order", "phone"], "View order"),
  delivered: T("delivered", `Order {{1}} has been delivered. Thank you for using ${BRAND.name}! Reply here if anything is wrong.`, ["order"], "View order"),
  balance_due: T("balance_due", `Order {{1}} needs a balance of {{2}} ({{3}}). Please pay it so we can hand over your items.`, ["order", "amount", "reason"], "Pay balance"),
  refund_issued: T("refund_issued", `We've refunded {{1}} for order {{2}}. It can take a few days to reach your account.`, ["amount", "order"], "View order"),
  shipping_quote: T("shipping_quote", `Hi {{1}}, here is your ${BRAND.name} shipping quote for {{2}}: {{3}}. To book, pay {{4}} with MoMo or card using the button below.`, ["name", "route", "quote", "amount"], "Pay and book"),
  quote_expiring: T("quote_expiring", `Your ${BRAND.name} quote of {{1}} expires in about 2 hours. Pay now to lock the price.`, ["amount"], "Pay now"),
} as const;

export type TemplateName = keyof typeof TEMPLATES;
export type TemplateParams<N extends TemplateName> = Record<(typeof TEMPLATES)[N]["params"][number], string>;

export function renderTemplate<N extends TemplateName>(name: N, params: TemplateParams<N>): string {
  const def = TEMPLATES[name];
  return def.params.reduce((text, key, i) => text.replaceAll(`{{${i + 1}}}`, (params as Record<string, string>)[key] ?? ""), def.body as string);
}

/** Cloud API components for a template send. */
export function templateComponents<N extends TemplateName>(name: N, params: TemplateParams<N>, buttonUrlSuffix?: string): TemplateComponent[] {
  const def = TEMPLATES[name];
  const components: TemplateComponent[] = [
    { type: "body", parameters: def.params.map((k) => ({ type: "text" as const, text: (params as Record<string, string>)[k] ?? "" })) },
  ];
  if (def.button && buttonUrlSuffix) components.push({ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: buttonUrlSuffix }] });
  return components;
}
