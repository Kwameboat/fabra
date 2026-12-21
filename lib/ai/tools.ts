import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { parseProductInput } from "@/lib/catalog/resolve-short-link";
import { getCatalog, getProductCached, searchProductsCached } from "@/lib/catalog/service";
import { PLATFORMS, ProductNotFoundError, type Product, type ProductSummary } from "@/lib/catalog/types";
import { loadPricingConfig, loadProhibitedItems } from "@/lib/config/pricing";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { convertMinor } from "@/lib/fx/decimal";
import { getCurrentRates } from "@/lib/fx/service";
import { searchKnowledge, GOOD_MATCH_SIMILARITY } from "@/lib/kb/service";
import { formatMoney } from "@/lib/money";
import { shippingWeightKg } from "@/lib/catalog/weights";
import { airFreightPerPieceMinor } from "@/lib/shipping/item-estimate";
import { loadItemShippingParams } from "@/lib/shipping/item-params";
import { STATUS_LABELS, type OrderStatus } from "@/lib/orders/state-machine";
import { orderNumberLabel } from "@/lib/payments/reference";
import type { QuoteLine } from "@/lib/pricing/types";
import { createQuote, QuoteError } from "@/lib/quotes/service";
import { formatRemaining, isQuoteExpired } from "@/lib/quotes/time";
import { getStorage } from "@/lib/storage";
import { countryName } from "@/lib/shipping/countries";
import { createLead, LeadError, leadLabel } from "@/lib/shipping/leads";
import { GH_CITY_REGION, resolvePlace } from "@/lib/shipping/resolve";
import { createEstimate, EstimateError, listPresets, methodSummary, routeLabel } from "@/lib/shipping/service";
import { CARGO_TYPES, SHIPPING_METHODS } from "@/lib/shipping/types";
import type { ToolSpec } from "./types";

export interface ToolContext {
  userId: string | null;
  conversationId: string;
  /** Storage paths of photos the customer uploaded in this conversation. */
  imagePaths: string[];
}

/** A source shown as a chip under the answer. */
export interface Source {
  kind: "kb" | "web" | "link";
  title: string;
  url: string;
  lastReviewed?: string | null;
}

export interface ToolResult {
  /** Plain-language result the model (and the offline mock) answers from. */
  summary: string;
  data?: unknown;
  sources?: Source[];
  /** search_knowledge_base: whether anything matched well (else it's logged as a knowledge gap). */
  kbMatched?: boolean;
  error?: string;
}

interface Tool<S extends z.ZodType> {
  name: string;
  description: string;
  schema: S;
  /** Only offered to signed-in customers. */
  needsUser?: boolean;
  run(args: z.infer<S>, ctx: ToolContext): Promise<ToolResult>;
}

const define = <S extends z.ZodType>(t: Tool<S>) => t;

const appUrl = (path: string) => new URL(path, env().APP_URL).toString();

async function ghsFromFen(fen: number) {
  const [fx, config] = await Promise.all([getCurrentRates(), loadPricingConfig()]);
  return convertMinor(fen, fx.CNY_GHS, config.fx_margin_bps);
}

/** Estimated air freight per piece (shared parcel), for the assistant's answers. */
async function airShippingPerPiece(p: { weightKg?: number | null; titleEn: string; title?: string; category?: string }): Promise<string | null> {
  const params = await loadItemShippingParams();
  if (!params) return null;
  const minor = airFreightPerPieceMinor(params, shippingWeightKg(p, params.defaultWeights).kg);
  return minor ? formatMoney(minor) : null;
}

async function describeProduct(p: Product) {
  const variants = await Promise.all(
    p.variants.slice(0, 12).map(async (v) => ({
      skuId: v.skuId,
      options: Object.entries(v.attributes)
        .map(([k, val]) => `${k}: ${val}`)
        .join(", "),
      approxItemPriceGhs: formatMoney(await ghsFromFen(v.priceFen)),
      inStock: v.stock === null ? "unknown" : v.stock > 0,
    })),
  );
  return {
    platform: p.platform,
    productId: p.productId,
    title: p.titleEn,
    moq: p.moq,
    priceBreaks: await priceBreaks(p.priceTiers),
    approxAirShippingPerPieceGhs: await airShippingPerPiece(p),
    sellerRating: p.sellerRating,
    weightKnown: p.weightKg !== null,
    variants,
    productPage: appUrl(`/p/${p.platform}/${p.productId}`),
  };
}

async function summarise(results: ProductSummary[]) {
  return Promise.all(
    results.slice(0, 6).map(async (r) => ({
      platform: r.platform,
      productId: r.productId,
      title: r.titleEn,
      fromPriceGhs: formatMoney(await ghsFromFen(r.priceFen)),
      moq: r.moq,
      priceBreaks: await priceBreaks(r.priceTiers ?? []),
      approxAirShippingPerPieceGhs: await airShippingPerPiece(r),
      sellerRating: r.sellerRating,
      productPage: appUrl(`/p/${r.platform}/${r.productId}`),
    })),
  );
}

/** 1688 price breaks in GHS, e.g. "GHS 30.00 each from 3 pcs, GHS 25.00 each from 50 pcs". Empty when there are none. */
async function priceBreaks(tiers: { minQty: number; priceFen: number }[]): Promise<string> {
  if (tiers.length < 2) return "";
  const parts = await Promise.all(tiers.map(async (t) => `${formatMoney(await ghsFromFen(t.priceFen))} each from ${t.minQty} pcs`));
  return parts.join(", ");
}

function listSummary(items: Awaited<ReturnType<typeof summarise>>, intro: string) {
  if (!items.length) return "No matching products found. Ask the customer for a product link or a clearer description.";
  return `${intro}\n${items.map((i) => `- ${i.title} [${i.platform}]: from ${i.fromPriceGhs} per item before shipping${i.moq > 1 ? ` (minimum order ${i.moq})` : ""}${i.priceBreaks ? `; price breaks: ${i.priceBreaks}` : ""}${i.approxAirShippingPerPieceGhs ? `; air shipping about ${i.approxAirShippingPerPieceGhs} per piece (estimate)` : ""}. ${i.productPage}`).join("\n")}`;
}

const platform = z.enum(PLATFORMS);

export const TOOLS = [
  define({
    name: "lookup_product_by_url",
    description: "Look up a product from a 1688, Taobao, Tmall, Pinduoduo or AliExpress link. Returns title, options (skuId), approximate item prices in GHS, MOQ and seller rating.",
    schema: z.object({ url: z.string().min(8).max(2000) }),
    async run({ url }) {
      const parsed = await parseProductInput(url);
      if (!parsed) return { summary: "That link isn't a product page from a supported site (1688, Taobao, Tmall, Pinduoduo, AliExpress).", error: "UNSUPPORTED_LINK" };
      const product = await describeProduct(await getProductCached(parsed.platform, parsed.productId));
      const options = product.variants.map((v) => `${v.options || "default"} (${v.approxItemPriceGhs})`).join("; ");
      return {
        summary: `Found "${product.title}". Options: ${options}.${product.moq > 1 ? ` Minimum order: ${product.moq}.` : ""}${product.priceBreaks ? ` Price breaks: ${product.priceBreaks}.` : ""}${product.approxAirShippingPerPieceGhs ? ` Air shipping is about ${product.approxAirShippingPerPieceGhs} per piece (estimate).` : ""} Item prices only; shipping, fees and duty come with the quote. Product page: ${product.productPage}`,
        data: product,
        sources: [{ kind: "link", title: product.title, url: product.productPage }],
      };
    },
  }),
  define({
    name: "search_products_by_text",
    description: "Search the Chinese marketplaces by description (English is fine). 1688 (wholesale, the main source) results come first; set platform to \"1688\" for 1688 only.",
    schema: z.object({ query: z.string().min(2).max(200), platform: platform.optional() }),
    async run({ query, platform: p }) {
      const items = await summarise(await searchProductsCached(query, { platform: p }));
      return { summary: listSummary(items, `Products matching "${query}":`), data: items, sources: items.slice(0, 3).map((i) => ({ kind: "link" as const, title: i.title, url: i.productPage })) };
    },
  }),
  define({
    name: "search_products_by_image",
    description: "Find products that look like a photo the customer uploaded in this chat. Pass the photo id given in their message.",
    schema: z.object({ imageId: z.string().min(3).max(200) }),
    async run({ imageId }, ctx) {
      if (!ctx.imagePaths.includes(imageId)) return { summary: "I can't find that photo in this chat. Ask the customer to upload it again.", error: "UNKNOWN_IMAGE" };
      const url = await getStorage().signedUrl("search-images", imageId, 600);
      const items = await summarise(await getCatalog().searchByImage({ url }));
      return { summary: listSummary(items, "Products that look like the photo:"), data: items, sources: items.slice(0, 3).map((i) => ({ kind: "link" as const, title: i.title, url: i.productPage })) };
    },
  }),
  define({
    name: "get_product_details",
    description: "Get full details (options with skuId, prices, MOQ) of a product by platform and product id.",
    schema: z.object({ platform, productId: z.string().min(1).max(64) }),
    async run({ platform: p, productId }) {
      const product = await describeProduct(await getProductCached(p, productId));
      return { summary: `"${product.title}": ${product.variants.map((v) => `${v.skuId} = ${v.options || "default"} (${v.approxItemPriceGhs})`).join("; ")}.${product.moq > 1 ? ` Minimum order: ${product.moq}.` : ""}${product.priceBreaks ? ` Price breaks: ${product.priceBreaks}.` : ""}`, data: product };
    },
  }),
  define({
    name: "create_quote",
    description: "Create an all-in GHS quote (item, China delivery, service fee, freight, duty, payment fee) for one product option. Use the skuId from the product lookup.",
    schema: z.object({ platform, productId: z.string().min(1).max(64), skuId: z.string().min(1).max(64), quantity: z.number().int().min(1).max(100_000), shippingMethod: z.enum(["air", "sea"]) }),
    async run(a, ctx) {
      const { quoteId } = await createQuote({ userId: ctx.userId, method: a.shippingMethod, lines: [{ platform: a.platform, productId: a.productId, skuId: a.skuId, quantity: a.quantity }], request: { inputType: "text", rawInput: "assistant" } });
      const [q] = await db.select().from(schema.quotes).where(eq(schema.quotes.id, quoteId));
      const lines = q!.lineItems as QuoteLine[];
      const expires = q!.expiresAt.toLocaleString("en-GB", { timeZone: "Africa/Accra", dateStyle: "medium", timeStyle: "short" });
      const link = appUrl(`/quotes/${quoteId}`);
      return {
        summary: `Quote total: ${formatMoney(q!.totalMinor)} (${lines.map((l) => `${l.label} ${formatMoney(l.amountMinor)}${l.estimated ? " est." : ""}`).join(", ")}). Valid until ${expires} Ghana time.${q!.weightEstimated ? " The weight is estimated, so freight may be adjusted after weighing." : ""} Quote: ${link}`,
        data: { quoteId, totalGhs: formatMoney(q!.totalMinor), validUntil: expires, weightEstimated: q!.weightEstimated, quotePage: link },
        sources: [{ kind: "link", title: "Your quote", url: link }],
      };
    },
  }),
  define({
    name: "create_payment_link",
    description: "Get the payment link for a quote (MoMo or card through Paystack). The customer signs in with their phone to pay.",
    schema: z.object({ quoteId: z.string().uuid() }),
    async run({ quoteId }, ctx) {
      const [q] = await db.select().from(schema.quotes).where(eq(schema.quotes.id, quoteId));
      if (!q || (q.userId && q.userId !== ctx.userId)) return { summary: "That quote wasn't found.", error: "NOT_FOUND" };
      if (q.status !== "active" || isQuoteExpired(q)) return { summary: "That quote has expired or was already used. Create a fresh quote.", error: "QUOTE_CLOSED" };
      const link = appUrl(`/checkout/${quoteId}`);
      return { summary: `Pay ${formatMoney(q.totalMinor)} here (valid for ${formatRemaining(q.expiresAt)}): ${link}`, data: { paymentPage: link }, sources: [{ kind: "link", title: "Pay now", url: link }] };
    },
  }),
  define({
    name: "get_order_status",
    description: "Get the status of one of the signed-in customer's orders by order number (e.g. FB-1001).",
    schema: z.object({ orderNumber: z.string().regex(/^(FB-?)?\d{1,10}$/i) }),
    needsUser: true,
    async run({ orderNumber }, ctx) {
      if (!ctx.userId) return { summary: "The customer needs to sign in to see order status.", error: "SIGN_IN" };
      const number = Number(orderNumber.replace(/\D/g, ""));
      const [o] = await db.select().from(schema.orders).where(and(eq(schema.orders.number, number), eq(schema.orders.userId, ctx.userId)));
      if (!o) return { summary: `No order ${orderNumberLabel(number)} on this account.`, error: "NOT_FOUND" };
      const [last] = await db.select().from(schema.orderEvents).where(eq(schema.orderEvents.orderId, o.id)).orderBy(desc(schema.orderEvents.createdAt)).limit(1);
      const link = appUrl(`/orders/${o.id}`);
      const since = last ? ` since ${last.createdAt.toLocaleDateString("en-GB", { timeZone: "Africa/Accra", day: "numeric", month: "short" })}` : "";
      return {
        summary: `Order ${orderNumberLabel(o.number)}: ${STATUS_LABELS[o.status as OrderStatus]}${since}.${o.balanceDueMinor > 0 ? ` Balance due: ${formatMoney(o.balanceDueMinor)}.` : ""} Details: ${link}`,
        data: { status: o.status, balanceDue: o.balanceDueMinor, orderPage: link },
        sources: [{ kind: "link", title: `Order ${orderNumberLabel(o.number)}`, url: link }],
      };
    },
  }),
  define({
    name: "create_support_ticket",
    description: "Hand the conversation to a human on our team. Use when the customer asks for a person, is upset, wants a refund or has a dispute, or when you can't help after two tries.",
    schema: z.object({ summary: z.string().min(5).max(1000), orderNumber: z.string().optional() }),
    async run({ summary, orderNumber }, ctx) {
      let orderId: string | null = null;
      if (orderNumber && ctx.userId) {
        const [o] = await db.select({ id: schema.orders.id }).from(schema.orders).where(and(eq(schema.orders.number, Number(orderNumber.replace(/\D/g, ""))), eq(schema.orders.userId, ctx.userId)));
        orderId = o?.id ?? null;
      }
      const [t] = await db.insert(schema.supportTickets).values({ userId: ctx.userId, conversationId: ctx.conversationId, orderId, summary }).returning({ id: schema.supportTickets.id });
      return {
        summary: `I've passed this to our team (ticket ${t!.id.slice(0, 8).toUpperCase()}). ${ctx.userId ? "Someone will reply on WhatsApp during working hours." : "To get a reply, the customer should sign in or share their WhatsApp number in this chat."}`,
        data: { ticketId: t!.id },
      };
    },
  }),
  define({
    name: "search_knowledge_base",
    description: "Search FaBraH's reviewed articles about shipping, customs, duty, buying from China, payments and selling in Ghana. Use before answering any factual question.",
    schema: z.object({ query: z.string().min(2).max(300), category: z.string().max(40).optional() }),
    async run({ query, category }) {
      const hits = await searchKnowledge(query, { category, limit: 6 });
      const good = hits.filter((h) => h.similarity >= GOOD_MATCH_SIMILARITY);
      if (!good.length) return { summary: "Nothing in the knowledge base covers this well.", kbMatched: false, data: [] };
      const seen = new Set<string>();
      const sources: Source[] = [];
      for (const h of good) {
        if (seen.has(h.slug)) continue;
        seen.add(h.slug);
        sources.push({ kind: "kb", title: h.title, url: `/ask/kb/${h.slug}`, lastReviewed: h.lastReviewedAt?.toISOString().slice(0, 10) ?? null });
      }
      const top = good[0]!;
      const excerpt = top.content.replace(/^.*\n\n/, "").slice(0, 600);
      return {
        summary: `From "${top.title}"${top.lastReviewedAt ? ` (last reviewed ${top.lastReviewedAt.toISOString().slice(0, 10)})` : " (not yet reviewed, so check the official source)"}:\n${excerpt}`,
        data: good.map((h) => ({ title: h.title, content: h.content, lastReviewed: h.lastReviewedAt?.toISOString().slice(0, 10) ?? "not reviewed", needsReview: h.needsReview, officialSources: h.sourceUrls })),
        sources,
        kbMatched: true,
      };
    },
  }),
  define({
    name: "estimate_shipping",
    description:
      "Estimate the cost of shipping goods from any country to Ghana (or elsewhere) by express, air or sea, with transit times. Works for guests. Use item presets (e.g. fridge, tv-55, laptop, phone, clothes-bag, small-box, medium-box, large-box, motorbike) or give sizes in cm and weight in kg.",
    schema: z.object({
      origin: z.string().min(2).max(60).describe("Country or city it ships from, e.g. 'Dubai', 'UK', 'CN'"),
      destination: z.string().max(60).optional().describe("Country or Ghana city it goes to; default Ghana"),
      items: z
        .array(
          z.object({
            preset: z.string().max(40).optional(),
            lengthCm: z.number().positive().optional(),
            widthCm: z.number().positive().optional(),
            heightCm: z.number().positive().optional(),
            weightKg: z.number().positive().optional(),
            quantity: z.number().int().min(1).max(500).default(1),
          }),
        )
        .min(1)
        .max(20),
      cargoType: z.enum(CARGO_TYPES).optional(),
      description: z.string().max(300).optional(),
      declaredValueUsd: z.number().nonnegative().optional(),
      doorDelivery: z.boolean().optional(),
      methods: z.array(z.enum(SHIPPING_METHODS)).optional(),
    }),
    async run(args, ctx) {
      const origin = resolvePlace(args.origin);
      if (!origin) return { summary: `I don't recognise "${args.origin}" as a country or city. Ask which country it ships from.`, error: "UNKNOWN_ORIGIN" };
      const dest = args.destination ? resolvePlace(args.destination) : { country: "GH" };
      if (!dest) return { summary: `I don't recognise "${args.destination}" as a destination.`, error: "UNKNOWN_DESTINATION" };
      const presets = await listPresets();
      const findPreset = (q: string) => {
        const k = q.toLowerCase().replace(/s$/, "").replace(/["”]/g, "");
        return presets.find((p) => p.slug === k || p.name.toLowerCase().replace(/["”]/g, "") === k) ?? presets.find((p) => p.slug.includes(k) || p.name.toLowerCase().includes(k));
      };
      const packages = [];
      for (const it of args.items) {
        const p = it.preset ? findPreset(it.preset) : undefined;
        if (p) {
          packages.push({ preset: p.slug, lengthCm: Number(p.lengthCm), widthCm: Number(p.widthCm), heightCm: Number(p.heightCm), weightKg: Number(p.weightKg), quantity: it.quantity });
        } else if (it.lengthCm && it.widthCm && it.heightCm && it.weightKg) {
          packages.push({ lengthCm: it.lengthCm, widthCm: it.widthCm, heightCm: it.heightCm, weightKg: it.weightKg, quantity: it.quantity });
        } else {
          return {
            summary: `I need the size (length × width × height in cm) and weight in kg${it.preset ? ` for "${it.preset}"` : ""}, or one of these common items: ${presets.map((x) => x.name).join(", ")}.`,
            error: "MISSING_DETAILS",
          };
        }
      }
      const destCity = dest.country === "GH" && dest.city ? dest.city : undefined;
      try {
        const est = await createEstimate(
          {
            origin,
            destination: { country: dest.country, city: destCity ?? dest.city, region: destCity ? GH_CITY_REGION[destCity.toLowerCase()] : undefined, delivery: args.doorDelivery ? "door" : "pickup" },
            packages,
            cargoType: args.cargoType,
            description: args.description,
            declaredValue: args.declaredValueUsd ? { amount: args.declaredValueUsd, currency: "USD" } : undefined,
            methods: args.methods,
          },
          ctx.userId,
        );
        const link = appUrl(`/ship/e/${est.shareId}`);
        const route = routeLabel(est.inputs);
        if (est.result.noRates) {
          return {
            summary: `We don't have an instant price from ${countryName(origin.country)} yet. Offer create_shipping_lead (estimate ${est.shareId}) so the team sends a firm quote on WhatsApp. Estimate page: ${link}`,
            data: { estimateId: est.shareId, noRates: true },
            sources: [{ kind: "link", title: "Shipping estimate", url: link }],
          };
        }
        return {
          summary: [
            `Shipping estimate, ${route} (${est.result.actualKg} kg, ${est.result.totalCbm} m³):`,
            ...est.result.methods.map((m) => `- ${methodSummary(m, formatMoney)}`),
            `Estimate only: the final price depends on the measured weight and size.${est.result.duty === "included" ? " Includes an estimate of duties and taxes." : " Duties and taxes are not included."} Details and booking: ${link}`,
          ].join("\n"),
          data: { estimateId: est.shareId, methods: est.result.methods.map((m) => ({ method: m.method, low: m.lowMinor, high: m.highMinor, days: [m.transitDaysMin, m.transitDaysMax], tags: m.tags })) },
          sources: [{ kind: "link", title: "Shipping estimate", url: link }],
        };
      } catch (err) {
        if (err instanceof EstimateError) return { summary: err.message, error: "ESTIMATE_REFUSED" };
        throw err;
      }
    },
  }),
  define({
    name: "create_shipping_lead",
    description: "Ask the team for a firm shipping quote (they reply on WhatsApp with a price and payment link). Use after estimate_shipping when the customer wants to book, the route has no instant rate, or the cargo is complex.",
    schema: z.object({
      estimateId: z.string().max(40).optional().describe("The estimateId returned by estimate_shipping"),
      contactName: z.string().min(2).max(80),
      whatsappPhone: z.string().max(30).optional().describe("Needed if the customer is not signed in"),
      notes: z.string().max(1000).optional(),
    }),
    async run({ estimateId, contactName, whatsappPhone, notes }, ctx) {
      let phone = whatsappPhone;
      if (!phone && ctx.userId) {
        const [u] = await db.select({ phone: schema.users.phone }).from(schema.users).where(eq(schema.users.id, ctx.userId));
        phone = u?.phone;
      }
      if (!phone) return { summary: "Ask for the customer's WhatsApp number so the team can send the quote.", error: "NEED_PHONE" };
      try {
        const { leadId } = await createLead({ shareId: estimateId, contactName, whatsappPhone: phone, notes }, ctx.userId);
        return { summary: `Done: request ${leadLabel(leadId)} is with our shipping team. They'll send a firm price and a payment link on WhatsApp, usually within one working day.`, data: { lead: leadLabel(leadId) } };
      } catch (err) {
        if (err instanceof LeadError) return { summary: err.message, error: "LEAD_REFUSED" };
        throw err;
      }
    },
  }),
  define({
    name: "get_fx_rate",
    description: "Get the exchange rate we currently use (CNY or USD to GHS).",
    schema: z.object({ from: z.enum(["CNY", "USD"]), to: z.literal("GHS") }),
    async run({ from }) {
      const fx = await getCurrentRates();
      const rate = from === "CNY" ? fx.CNY_GHS : fx.USD_GHS;
      return { summary: `Our current rate is 1 ${from} = ${Number(rate).toFixed(4)} GHS (quotes add a small FX margin and lock the rate until the quote expires).`, data: { from, to: "GHS", rate } };
    },
  }),
  define({
    name: "get_prohibited_items",
    description: "List items we can't buy or ship, and items with restrictions.",
    schema: z.object({}),
    async run() {
      const rows = await loadProhibitedItems();
      const link = appUrl("/prohibited-items");
      return {
        summary: `Prohibited: ${rows.filter((r) => r.rule === "prohibited").map((r) => r.name).join(", ")}. Restricted: ${rows.filter((r) => r.rule !== "prohibited").map((r) => r.name).join(", ") || "none"}. Full list: ${link}`,
        data: rows.map((r) => ({ name: r.name, rule: r.rule, message: r.message })),
        sources: [{ kind: "link", title: "Prohibited items", url: link }],
      };
    },
  }),
] as const;

export type ToolName = (typeof TOOLS)[number]["name"];

export function toolSpecs(opts: { signedIn: boolean }): ToolSpec[] {
  return TOOLS.filter((t) => opts.signedIn || !("needsUser" in t && t.needsUser)).map((t) => ({
    name: t.name,
    description: t.description,
    parameters: z.toJSONSchema(t.schema, { target: "draft-7" }) as Record<string, unknown>,
  }));
}

/** Validates and runs a tool call. Errors become a result the model can explain, never a crash. */
export async function runTool(name: string, rawArgs: string, ctx: ToolContext): Promise<ToolResult> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { summary: `Unknown tool ${name}.`, error: "UNKNOWN_TOOL" };
  let json: unknown;
  try {
    json = JSON.parse(rawArgs || "{}");
  } catch {
    return { summary: "The tool arguments were not valid JSON.", error: "BAD_ARGS" };
  }
  const parsed = tool.schema.safeParse(json);
  if (!parsed.success) return { summary: `Invalid arguments: ${z.prettifyError(parsed.error)}`, error: "BAD_ARGS" };
  try {
    return await (tool.run as (a: unknown, c: ToolContext) => Promise<ToolResult>)(parsed.data, ctx);
  } catch (err) {
    if (err instanceof QuoteError) return { summary: err.message, error: err.code };
    if (err instanceof ProductNotFoundError) return { summary: "That product couldn't be found. It may have been removed by the seller.", error: "NOT_FOUND" };
    throw err;
  }
}
