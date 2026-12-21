/**
 * FaBraH database schema (Drizzle ORM, Postgres on Supabase).
 *
 * Conventions
 * - Money is always an integer in minor units (pesewas for GHS, fen for CNY, cents for USD)
 *   stored in a `*_minor` bigint column, with the currency stored beside it.
 * - Percentages are stored as basis points (1% = 100 bps) so pricing maths stays integer-friendly.
 * - Every table has RLS enabled. Customer-facing policies only expose the signed-in user's own rows.
 *   Staff/admin screens use the server-side connection (service role), which bypasses RLS.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgPolicy,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { anonRole, authenticatedRole, authUid, authUsers } from "drizzle-orm/supabase";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const money = (name: string) => bigint(name, { mode: "number" });
const currency = (name = "currency") => text(name).notNull().default("GHS");

/** Policy: authenticated user can read rows where `column` = auth.uid(). */
const ownRead = (name: string, column = "user_id") =>
  pgPolicy(name, {
    for: "select",
    to: authenticatedRole,
    using: sql`${sql.identifier(column)} = ${authUid}`,
  });

/** Policy: authenticated user can do everything with rows where `column` = auth.uid(). */
const ownAll = (name: string, column = "user_id") =>
  pgPolicy(name, {
    for: "all",
    to: authenticatedRole,
    using: sql`${sql.identifier(column)} = ${authUid}`,
    withCheck: sql`${sql.identifier(column)} = ${authUid}`,
  });

/** Policy: rows readable by anyone (anon + authenticated) when `condition` holds. */
const publicRead = (name: string, condition = sql`true`) =>
  pgPolicy(name, { for: "select", to: [anonRole, authenticatedRole], using: condition });

/** Policy: authenticated user can read child rows whose order belongs to them. */
const ownOrderRead = (name: string) =>
  pgPolicy(name, {
    for: "select",
    to: authenticatedRole,
    using: sql`exists (select 1 from public.orders o where o.id = order_id and o.user_id = ${authUid})`,
  });

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const userRole = pgEnum("user_role", ["customer", "staff", "admin"]);
export const platform = pgEnum("platform", ["1688", "taobao", "tmall", "pinduoduo", "aliexpress"]);
export const quoteInputType = pgEnum("quote_input_type", ["url", "image", "text"]);
export const quoteStatus = pgEnum("quote_status", ["active", "expired", "converted", "cancelled"]);
/** Freight method for China purchases (the estimator has its own wider list). */
export const purchaseShippingMethod = pgEnum("purchase_shipping_method", ["air", "sea"]);
export const shippingMethod = pgEnum("shipping_method", [
  "express",
  "air",
  "sea_lcl",
  "sea_fcl_20",
  "sea_fcl_40",
]);
export const cargoType = pgEnum("cargo_type", [
  "general",
  "batteries",
  "liquids",
  "food",
  "documents",
  "fragile",
  "high_value",
]);
export const deliveryMethod = pgEnum("delivery_method", ["pickup", "delivery"]);

export const ORDER_STATUSES = [
  "QUOTED",
  "AWAITING_PAYMENT",
  "PAID",
  "PURCHASING",
  "PURCHASED",
  "AT_CHINA_WAREHOUSE",
  "QC_DONE",
  "IN_BATCH",
  "SHIPPED",
  "ARRIVED_GHANA",
  "CUSTOMS_CLEARED",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  // Side states. BALANCE_DUE is a flag (orders.balance_due_minor > 0), not a state: see docs/decisions.md.
  "ON_HOLD",
  "CANCELLED",
  "REFUND_PENDING",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
  "PROBLEM",
] as const;
export const orderStatus = pgEnum("order_status", ORDER_STATUSES);

export const orderItemStatus = pgEnum("order_item_status", [
  "pending",
  "purchased",
  "out_of_stock",
  "substitute_offered",
  "substituted",
  "refunded",
]);
export const actorType = pgEnum("actor_type", ["system", "customer", "staff", "partner", "webhook"]);
export const paymentKind = pgEnum("payment_kind", ["initial", "balance", "lead"]);
export const paymentStatus = pgEnum("payment_status", ["pending", "success", "failed", "abandoned"]);
export const refundStatus = pgEnum("refund_status", ["pending", "processed", "failed"]);
export const shipmentStatus = pgEnum("shipment_status", ["open", "shipped", "arrived", "closed"]);
export const notificationChannel = pgEnum("notification_channel", ["whatsapp", "sms"]);
export const notificationStatus = pgEnum("notification_status", [
  "queued",
  "sent",
  "delivered",
  "read",
  "failed",
  "mock",
]);
export const costCategory = pgEnum("cost_category", ["authentication", "utility", "marketing", "service"]);
export const conversationChannel = pgEnum("conversation_channel", ["app", "web", "whatsapp"]);
export const messageRole = pgEnum("message_role", ["system", "user", "assistant", "tool"]);
export const ticketStatus = pgEnum("ticket_status", ["open", "pending", "resolved"]);
export const leadStatus = pgEnum("lead_status", [
  "NEW",
  "CONTACTED",
  "QUOTED",
  "BOOKED",
  "CLOSED_WON",
  "CLOSED_LOST",
]);
export const articleStatus = pgEnum("article_status", ["draft", "published"]);
export const gapStatus = pgEnum("gap_status", ["open", "drafted", "resolved", "ignored"]);
export const fxSource = pgEnum("fx_source", ["provider", "manual", "mock"]);
export const prohibitedRule = pgEnum("prohibited_rule", ["prohibited", "restricted", "sea_only", "surcharge"]);

// ---------------------------------------------------------------------------
// Users & addresses
// ---------------------------------------------------------------------------

export const users = pgTable(
  "users",
  {
    id: uuid("id")
      .primaryKey()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    /** E.164, e.g. +233241234567 */
    phone: text("phone").notNull().unique(),
    name: text("name"),
    email: text("email"),
    role: userRole("role").notNull().default("customer"),
    whatsappOptIn: boolean("whatsapp_opt_in").notNull().default(true),
    /** Data Protection Act consent given at sign-up. */
    consentAt: timestamp("consent_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  () => [
    pgPolicy("users_select_own", { for: "select", to: authenticatedRole, using: sql`id = ${authUid}` }),
    pgPolicy("users_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`id = ${authUid}`,
      // Customers can never change their own role.
      withCheck: sql`id = ${authUid} and role = 'customer'`,
    }),
  ],
).enableRLS();

export const addresses = pgTable(
  "addresses",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    label: text("label"),
    region: text("region").notNull(),
    city: text("city").notNull(),
    area: text("area"),
    landmark: text("landmark"),
    gpsCode: text("gps_code"),
    phone: text("phone").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("addresses_user_idx").on(t.userId), ownAll("addresses_own")],
).enableRLS();

export const pickupLocations = pgTable(
  "pickup_locations",
  {
    id: id(),
    name: text("name").notNull(),
    region: text("region").notNull(),
    city: text("city").notNull(),
    address: text("address").notNull(),
    gpsCode: text("gps_code"),
    phone: text("phone"),
    hours: text("hours"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  () => [publicRead("pickup_locations_public", sql`active`)],
).enableRLS();

// ---------------------------------------------------------------------------
// Catalogue caches
// ---------------------------------------------------------------------------

export const productsCache = pgTable(
  "products_cache",
  {
    id: id(),
    platform: platform("platform").notNull(),
    productId: text("product_id").notNull(),
    provider: text("provider").notNull(),
    data: jsonb("data").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex("products_cache_platform_product_uq").on(t.platform, t.productId)],
).enableRLS();

/**
 * FaBraH's own product catalogue: every product a paid catalogue search (Elim) returned, kept so
 * later searches for the same or similar products are answered from here at no cost.
 * Server-only (RLS on, no policies).
 */
export const catalogProducts = pgTable(
  "catalog_products",
  {
    id: id(),
    platform: platform("platform").notNull(),
    productId: text("product_id").notNull(),
    titleEn: text("title_en").notNull(),
    image: text("image").notNull(),
    /** Lowest price in CNY fen when last seen (approximate; the product page fetches the live price). */
    priceFen: integer("price_fen").notNull(),
    moq: integer("moq").notNull().default(1),
    sellerRating: numeric("seller_rating", { precision: 3, scale: 2, mode: "number" }),
    provider: text("provider").notNull(),
    sellerName: text("seller_name"),
    /** Tmall store, or certified 1688 supplier with 3+ years: listed first, with a badge. */
    trusted: boolean("trusted").notNull().default(false),
    /** [{ minQty, priceFen }] quantity price breaks (1688). */
    priceTiers: jsonb("price_tiers").notNull().default([]),
    hidden: boolean("hidden").notNull().default(false),
    timesSeen: integer("times_seen").notNull().default(1),
    tsv: tsvector("tsv").generatedAlwaysAs(sql`to_tsvector('english', title_en)`),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("catalog_products_platform_product_uq").on(t.platform, t.productId), index("catalog_products_tsv_idx").using("gin", t.tsv)],
).enableRLS();

/** Searches sent to the paid catalogue API, so the same words aren't paid for twice. */
export const catalogSearches = pgTable(
  "catalog_searches",
  {
    id: id(),
    /** Lower-case, single-spaced query plus platform filter, e.g. "|running shoes". */
    queryKey: text("query_key").notNull(),
    provider: text("provider").notNull(),
    resultCount: integer("result_count").notNull(),
    searchedAt: timestamp("searched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("catalog_searches_query_uq").on(t.queryKey)],
).enableRLS();

export const translationsCache = pgTable(
  "translations_cache",
  {
    id: id(),
    /** sha256 of `${sourceLang}:${targetLang}:${sourceText}` */
    hash: text("hash").notNull().unique(),
    sourceLang: text("source_lang").notNull(),
    targetLang: text("target_lang").notNull(),
    sourceText: text("source_text").notNull(),
    translatedText: text("translated_text").notNull(),
    model: text("model"),
    createdAt: createdAt(),
  },
).enableRLS();

// ---------------------------------------------------------------------------
// Cart, quotes
// ---------------------------------------------------------------------------

export const cartItems = pgTable(
  "cart_items",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    platform: platform("platform").notNull(),
    productId: text("product_id").notNull(),
    skuId: text("sku_id"),
    quantity: integer("quantity").notNull(),
    productSnapshot: jsonb("product_snapshot").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("cart_items_user_idx").on(t.userId), ownAll("cart_items_own")],
).enableRLS();

export const quoteRequests = pgTable(
  "quote_requests",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    inputType: quoteInputType("input_type").notNull(),
    rawInput: text("raw_input"),
    imagePath: text("image_path"),
    createdAt: createdAt(),
  },
  (t) => [index("quote_requests_user_idx").on(t.userId), ownRead("quote_requests_own")],
).enableRLS();

export const quotes = pgTable(
  "quotes",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    quoteRequestId: uuid("quote_request_id").references(() => quoteRequests.id),
    status: quoteStatus("status").notNull().default("active"),
    shippingMethod: purchaseShippingMethod("shipping_method").notNull(),
    /** Itemised customer-facing lines: goods, service fee, freight, duty, payment fee... */
    lineItems: jsonb("line_items").notNull(),
    /** Exact FX rates used, e.g. { CNY_GHS: "1.95", USD_GHS: "15.4", fxMarginBps: 300 } */
    fxRates: jsonb("fx_rates").notNull(),
    /** Snapshot of pricing config values used, for audit. */
    pricingSnapshot: jsonb("pricing_snapshot").notNull(),
    subtotalMinor: money("subtotal_minor").notNull(),
    paymentFeeMinor: money("payment_fee_minor").notNull(),
    totalMinor: money("total_minor").notNull(),
    currency: currency(),
    weightEstimated: boolean("weight_estimated").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("quotes_user_idx").on(t.userId),
    index("quotes_status_expires_idx").on(t.status, t.expiresAt),
    ownRead("quotes_own"),
  ],
).enableRLS();

export const quoteItems = pgTable(
  "quote_items",
  {
    id: id(),
    quoteId: uuid("quote_id")
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    platform: platform("platform").notNull(),
    productId: text("product_id").notNull(),
    skuId: text("sku_id"),
    productSnapshot: jsonb("product_snapshot").notNull(),
    quantity: integer("quantity").notNull(),
    unitPriceMinor: money("unit_price_minor").notNull(),
    lineTotalMinor: money("line_total_minor").notNull(),
    currency: currency().default("CNY"),
    weightKg: numeric("weight_kg", { precision: 10, scale: 3 }),
    weightEstimated: boolean("weight_estimated").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("quote_items_quote_idx").on(t.quoteId),
    pgPolicy("quote_items_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`exists (select 1 from public.quotes q where q.id = quote_id and q.user_id = ${authUid})`,
    }),
  ],
).enableRLS();

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------

export const orders = pgTable(
  "orders",
  {
    id: id(),
    /** Human-friendly number shown to customers, e.g. FB-100042 (see migration sequence). */
    number: bigserial("number", { mode: "number" }).notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    quoteId: uuid("quote_id")
      .notNull()
      .unique()
      .references(() => quotes.id),
    status: orderStatus("status").notNull().default("AWAITING_PAYMENT"),
    /** Status to return to when leaving ON_HOLD / PROBLEM. */
    previousStatus: orderStatus("previous_status"),
    /** Outstanding balance (extra freight/duty). > 0 means a balance is due; blocks pickup/delivery. */
    balanceDueMinor: money("balance_due_minor").notNull().default(0),
    totalMinor: money("total_minor").notNull(),
    currency: currency(),
    partner: text("partner").notNull().default("manual"),
    partnerOrderId: text("partner_order_id"),
    deliveryMethod: deliveryMethod("delivery_method").notNull().default("pickup"),
    addressId: uuid("address_id").references(() => addresses.id),
    pickupLocationId: uuid("pickup_location_id").references(() => pickupLocations.id),
    deliveryFeeMinor: money("delivery_fee_minor").notNull().default(0),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("orders_user_idx").on(t.userId),
    index("orders_status_idx").on(t.status, t.updatedAt),
    ownRead("orders_own"),
  ],
).enableRLS();

export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    quoteItemId: uuid("quote_item_id")
      .notNull()
      .references(() => quoteItems.id),
    status: orderItemStatus("status").notNull().default("pending"),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("order_items_order_idx").on(t.orderId), ownOrderRead("order_items_own")],
).enableRLS();

export const orderEvents = pgTable(
  "order_events",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    fromStatus: orderStatus("from_status"),
    toStatus: orderStatus("to_status").notNull(),
    actorType: actorType("actor_type").notNull(),
    actorId: text("actor_id"),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("order_events_order_idx").on(t.orderId, t.createdAt), ownOrderRead("order_events_own")],
).enableRLS();

export const payments = pgTable(
  "payments",
  {
    id: id(),
    orderId: uuid("order_id").references(() => orders.id),
    leadId: uuid("lead_id"),
    kind: paymentKind("kind").notNull(),
    reference: text("reference").notNull().unique(),
    amountMinor: money("amount_minor").notNull(),
    currency: currency(),
    status: paymentStatus("status").notNull().default("pending"),
    channel: text("channel"),
    providerTransactionId: text("provider_transaction_id"),
    raw: jsonb("raw"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("payments_order_idx").on(t.orderId), ownOrderRead("payments_own")],
).enableRLS();

export const refunds = pgTable(
  "refunds",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id),
    amountMinor: money("amount_minor").notNull(),
    currency: currency(),
    reason: text("reason").notNull(),
    status: refundStatus("status").notNull().default("pending"),
    providerRefundId: text("provider_refund_id"),
    createdBy: uuid("created_by").references(() => users.id),
    raw: jsonb("raw"),
    createdAt: createdAt(),
  },
  (t) => [index("refunds_order_idx").on(t.orderId), ownOrderRead("refunds_own")],
).enableRLS();

export const credits = pgTable(
  "credits",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    orderId: uuid("order_id").references(() => orders.id),
    /** Positive = credit granted, negative = credit used. Balance = sum(). */
    amountMinor: money("amount_minor").notNull(),
    currency: currency(),
    reason: text("reason").notNull(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("credits_user_idx").on(t.userId), ownRead("credits_own")],
).enableRLS();

export const purchases = pgTable(
  "purchases",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id),
    orderItemId: uuid("order_item_id").references(() => orderItems.id),
    actualCostMinor: money("actual_cost_minor").notNull(),
    currency: currency().default("CNY"),
    sellerOrderNo: text("seller_order_no"),
    purchasedBy: uuid("purchased_by").references(() => users.id),
    purchasedAt: timestamp("purchased_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("purchases_order_idx").on(t.orderId)],
).enableRLS();

export const qcPhotos = pgTable(
  "qc_photos",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    orderItemId: uuid("order_item_id").references(() => orderItems.id),
    storagePath: text("storage_path").notNull(),
    uploadedBy: uuid("uploaded_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("qc_photos_order_idx").on(t.orderId), ownOrderRead("qc_photos_own")],
).enableRLS();

export const shipments = pgTable(
  "shipments",
  {
    id: id(),
    batchCode: text("batch_code").notNull().unique(),
    method: purchaseShippingMethod("method").notNull(),
    status: shipmentStatus("status").notNull().default("open"),
    carrier: text("carrier"),
    tracking: text("tracking"),
    departedAt: timestamp("departed_at", { withTimezone: true }),
    arrivedAt: timestamp("arrived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
).enableRLS();

export const shipmentItems = pgTable(
  "shipment_items",
  {
    id: id(),
    shipmentId: uuid("shipment_id")
      .notNull()
      .references(() => shipments.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .unique()
      .references(() => orders.id),
    weightKg: numeric("weight_kg", { precision: 10, scale: 3 }),
    volumeCbm: numeric("volume_cbm", { precision: 10, scale: 4 }),
    /** Freight balance already raised on the order for this measurement (re-measuring adjusts by the difference). */
    balanceRaisedMinor: money("balance_raised_minor").notNull().default(0),
    measuredAt: timestamp("measured_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("shipment_items_shipment_idx").on(t.shipmentId)],
).enableRLS();

// ---------------------------------------------------------------------------
// Notifications, conversations, support
// ---------------------------------------------------------------------------

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    orderId: uuid("order_id").references(() => orders.id),
    channel: notificationChannel("channel").notNull(),
    toPhone: text("to_phone").notNull(),
    template: text("template").notNull(),
    params: jsonb("params").notNull().default(sql`'{}'::jsonb`),
    /** Rendered text (mock mode / free-form replies). Never store OTP codes in production rows. */
    body: text("body"),
    status: notificationStatus("status").notNull().default("queued"),
    providerMessageId: text("provider_message_id"),
    costCategory: costCategory("cost_category").notNull(),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("notifications_user_idx").on(t.userId),
    index("notifications_provider_msg_idx").on(t.providerMessageId),
    ownRead("notifications_own"),
  ],
).enableRLS();

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    /** Anonymous visitor id (cookie) for logged-out assistant chats. */
    anonId: text("anon_id"),
    channel: conversationChannel("channel").notNull().default("app"),
    title: text("title"),
    /** WhatsApp number a logged-out visitor shared to unlock a higher daily chat limit (E.164). */
    contactPhone: text("contact_phone"),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    /** Cost in millionths of a US dollar. */
    costUsdMicro: bigint("cost_usd_micro", { mode: "number" }).notNull().default(0),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("conversations_user_idx").on(t.userId), index("conversations_anon_idx").on(t.anonId), ownRead("conversations_own")],
).enableRLS();

export const messages = pgTable(
  "messages",
  {
    id: id(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: messageRole("role").notNull(),
    content: text("content"),
    toolCalls: jsonb("tool_calls"),
    toolName: text("tool_name"),
    toolCallId: text("tool_call_id"),
    sources: jsonb("sources"),
    imagePath: text("image_path"),
    /** Staff member who wrote this message by hand (WhatsApp replies from the admin panel). */
    staffId: uuid("staff_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    pgPolicy("messages_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = ${authUid})`,
    }),
  ],
).enableRLS();

/** Messages customers send to the FaBraH WhatsApp number (one row per Meta message id, so re-deliveries are ignored). */
export const whatsappInbound = pgTable(
  "whatsapp_inbound",
  {
    id: id(),
    waMessageId: text("wa_message_id").notNull(),
    fromPhone: text("from_phone").notNull(),
    /** Meta message type: text, image, interactive, button, audio, ... */
    type: text("type").notNull(),
    text: text("text"),
    mediaId: text("media_id"),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    /** received → answered | handed_off | opted_out | ignored | failed */
    status: text("status").notNull().default("received"),
    error: text("error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("whatsapp_inbound_wa_id_uq").on(t.waMessageId), index("whatsapp_inbound_phone_idx").on(t.fromPhone, t.receivedAt)],
).enableRLS();

export const supportTickets = pgTable(
  "support_tickets",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id").references(() => conversations.id),
    orderId: uuid("order_id").references(() => orders.id),
    summary: text("summary").notNull(),
    status: ticketStatus("status").notNull().default("open"),
    assignedTo: uuid("assigned_to").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("support_tickets_status_idx").on(t.status), ownRead("support_tickets_own")],
).enableRLS();

// ---------------------------------------------------------------------------
// Shipping estimator
// ---------------------------------------------------------------------------

export const rateCards = pgTable(
  "rate_cards",
  {
    id: id(),
    name: text("name").notNull(),
    /** ISO-3166 alpha-2 country, or null when the lane is defined by region. */
    originCountry: text("origin_country"),
    /** Region label for fallback matching, e.g. "China", "Europe", "Rest of world". */
    originRegion: text("origin_region"),
    originCity: text("origin_city"),
    destCountry: text("dest_country").notNull().default("GH"),
    destCity: text("dest_city"),
    method: shippingMethod("method").notNull(),
    cargoType: cargoType("cargo_type").notNull().default("general"),
    /** Weight breaks / per-CBM / per-container prices. Shape validated by Zod in /lib/shipping. */
    pricing: jsonb("pricing").notNull(),
    /** Surcharges in bps: { fuelBps, peakBps, specialCargoBps, ... } plus flat fees in minor units. */
    surcharges: jsonb("surcharges").notNull().default(sql`'{}'::jsonb`),
    volumetricDivisor: integer("volumetric_divisor"),
    minChargeMinor: money("min_charge_minor").notNull().default(0),
    currency: currency().default("USD"),
    transitDaysMin: integer("transit_days_min").notNull(),
    transitDaysMax: integer("transit_days_max").notNull(),
    forwarder: text("forwarder"),
    validFrom: date("valid_from").notNull(),
    validTo: date("valid_to"),
    active: boolean("active").notNull().default(true),
    isPlaceholder: boolean("is_placeholder").notNull().default(false),
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("rate_cards_lane_idx").on(t.destCountry, t.method, t.originCountry, t.originRegion)],
).enableRLS();

export const itemPresets = pgTable(
  "item_presets",
  {
    id: id(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    icon: text("icon"),
    cargoType: cargoType("cargo_type").notNull().default("general"),
    weightKg: numeric("weight_kg", { precision: 10, scale: 3 }).notNull(),
    lengthCm: numeric("length_cm", { precision: 8, scale: 1 }).notNull(),
    widthCm: numeric("width_cm", { precision: 8, scale: 1 }).notNull(),
    heightCm: numeric("height_cm", { precision: 8, scale: 1 }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  () => [publicRead("item_presets_public")],
).enableRLS();

export const shippingEstimates = pgTable(
  "shipping_estimates",
  {
    id: id(),
    shareId: text("share_id").notNull().unique(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    inputs: jsonb("inputs").notNull(),
    results: jsonb("results").notNull(),
    rateCardVersions: jsonb("rate_card_versions").notNull(),
    hadRates: boolean("had_rates").notNull(),
    originCountry: text("origin_country").notNull(),
    destCountry: text("dest_country").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("shipping_estimates_route_idx").on(t.originCountry, t.destCountry)],
).enableRLS();

export const shippingLeads = pgTable(
  "shipping_leads",
  {
    id: id(),
    estimateId: uuid("estimate_id").references(() => shippingEstimates.id),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    contactName: text("contact_name").notNull(),
    whatsappPhone: text("whatsapp_phone").notNull(),
    pickupAddress: text("pickup_address"),
    preferredDate: date("preferred_date"),
    notes: text("notes"),
    photos: jsonb("photos").notNull().default(sql`'[]'::jsonb`),
    status: leadStatus("status").notNull().default("NEW"),
    assignedTo: uuid("assigned_to").references(() => users.id),
    firmQuoteMinor: money("firm_quote_minor"),
    currency: currency(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("shipping_leads_status_idx").on(t.status), ownRead("shipping_leads_own")],
).enableRLS();

export const dutyConfig = pgTable(
  "duty_config",
  {
    id: id(),
    country: text("country").notNull().default("GH"),
    itemCategory: text("item_category").notNull(),
    /** DutyComponent[] (lib/duty/components.ts): { name, rateBps, base: "cif" | "cif_plus_duty", kind? } */
    components: jsonb("components").notNull(),
    notes: text("notes"),
    /** false until a licensed customs broker has confirmed the figures. */
    verified: boolean("verified").notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("duty_config_country_category_uq").on(t.country, t.itemCategory)],
).enableRLS();

export const dutyProposalStatus = pgEnum("duty_proposal_status", ["pending", "approved", "rejected", "superseded"]);

/** Official pages the duty watcher checks daily (GRA customs tariffs and levies, VAT on imports). */
export const dutySources = pgTable(
  "duty_sources",
  {
    id: id(),
    url: text("url").notNull(),
    label: text("label").notNull(),
    country: text("country").notNull().default("GH"),
    active: boolean("active").notNull().default(true),
    lastHash: text("last_hash"),
    /** The page as text when it last changed (capped), so staff can see what the watcher read. */
    lastText: text("last_text"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    lastChangedAt: timestamp("last_changed_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("duty_sources_url_uq").on(t.url)],
).enableRLS();

/** A rate change the watcher found. Nothing reaches duty_config until staff approve it. */
export const dutyProposals = pgTable(
  "duty_proposals",
  {
    id: id(),
    sourceId: uuid("source_id").references(() => dutySources.id, { onDelete: "set null" }),
    country: text("country").notNull(),
    itemCategory: text("item_category").notNull(),
    components: jsonb("components").notNull(),
    oldComponents: jsonb("old_components"),
    summary: text("summary").notNull(),
    status: dutyProposalStatus("status").notNull().default("pending"),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("duty_proposals_status_idx").on(t.status, t.createdAt)],
).enableRLS();

export const prohibitedItems = pgTable(
  "prohibited_items",
  {
    id: id(),
    name: text("name").notNull(),
    rule: prohibitedRule("rule").notNull(),
    keywords: text("keywords").array().notNull().default(sql`'{}'::text[]`),
    message: text("message").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  () => [publicRead("prohibited_items_public", sql`active`)],
).enableRLS();

// ---------------------------------------------------------------------------
// FaBraH Assistant knowledge base
// ---------------------------------------------------------------------------

/** Embedding dimensions; must match OPENROUTER_EMBEDDING_MODEL (see docs/decisions.md). */
export const EMBEDDING_DIMENSIONS = 1536;

export const knowledgeArticles = pgTable(
  "knowledge_articles",
  {
    id: id(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    category: text("category").notNull(),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    sourceUrls: text("source_urls").array().notNull().default(sql`'{}'::text[]`),
    status: articleStatus("status").notNull().default("draft"),
    needsReview: boolean("needs_review").notNull().default(true),
    lastReviewedAt: timestamp("last_reviewed_at", { withTimezone: true }),
    reviewBy: date("review_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  () => [publicRead("knowledge_articles_public", sql`status = 'published'`)],
).enableRLS();

export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: id(),
    articleId: uuid("article_id")
      .notNull()
      .references(() => knowledgeArticles.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
    tsv: tsvector("tsv").generatedAlwaysAs(sql`to_tsvector('english', content)`),
    createdAt: createdAt(),
  },
  (t) => [
    index("knowledge_chunks_article_idx").on(t.articleId),
    index("knowledge_chunks_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("knowledge_chunks_tsv_idx").using("gin", t.tsv),
  ],
).enableRLS();

export const assistantFeedback = pgTable(
  "assistant_feedback",
  {
    id: id(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    /** 1 = thumbs up, -1 = thumbs down */
    rating: smallint("rating").notNull(),
    comment: text("comment"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("assistant_feedback_message_uq").on(t.messageId)],
).enableRLS();

export const knowledgeGaps = pgTable(
  "knowledge_gaps",
  {
    id: id(),
    question: text("question").notNull(),
    topic: text("topic"),
    count: integer("count").notNull().default(1),
    status: gapStatus("status").notNull().default("open"),
    draftArticleId: uuid("draft_article_id").references(() => knowledgeArticles.id),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("knowledge_gaps_status_idx").on(t.status, t.topic)],
).enableRLS();

export const aiUsage = pgTable(
  "ai_usage",
  {
    id: id(),
    conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
    feature: text("feature").notNull(),
    model: text("model").notNull(),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    costUsdMicro: bigint("cost_usd_micro", { mode: "number" }).notNull().default(0),
    latencyMs: integer("latency_ms"),
    success: boolean("success").notNull(),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [index("ai_usage_created_idx").on(t.createdAt), index("ai_usage_feature_idx").on(t.feature, t.createdAt)],
).enableRLS();

// ---------------------------------------------------------------------------
// Config, FX, webhooks
// ---------------------------------------------------------------------------

export const pricingConfig = pgTable(
  "pricing_config",
  {
    key: text("key").primaryKey(),
    value: jsonb("value").notNull(),
    description: text("description"),
    isPlaceholder: boolean("is_placeholder").notNull().default(true),
    updatedBy: uuid("updated_by").references(() => users.id),
    updatedAt: updatedAt(),
  },
).enableRLS();

export const configAuditLog = pgTable(
  "config_audit_log",
  {
    id: id(),
    tableName: text("table_name").notNull(),
    recordKey: text("record_key").notNull(),
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
    changedBy: uuid("changed_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("config_audit_log_record_idx").on(t.tableName, t.recordKey, t.createdAt)],
).enableRLS();

export const fxRates = pgTable(
  "fx_rates",
  {
    id: id(),
    base: text("base").notNull(),
    quote: text("quote").notNull(),
    /** Decimal string; parsed with exact decimal maths in /lib/fx. */
    rate: numeric("rate", { precision: 20, scale: 10 }).notNull(),
    source: fxSource("source").notNull(),
    setBy: uuid("set_by").references(() => users.id),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("fx_rates_pair_idx").on(t.base, t.quote, t.fetchedAt)],
).enableRLS();

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: id(),
    provider: text("provider").notNull(),
    eventId: text("event_id").notNull(),
    payload: jsonb("payload"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("webhook_events_provider_event_uq").on(t.provider, t.eventId)],
).enableRLS();

/** Fixed-window counters for rate limiting (OTP, chat, quotes). */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull().default(0),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
  },
).enableRLS();

// ---------------------------------------------------------------------------
// Staff sign-in with an authenticator app (TOTP)
// ---------------------------------------------------------------------------

/** One authenticator per staff/admin user. The secret is AES-GCM encrypted (lib/auth/vault.ts). */
export const staffTotp = pgTable("staff_totp", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  secretEnc: text("secret_enc").notNull(),
  /** Null while set-up is waiting for the first code. */
  enabledAt: timestamp("enabled_at", { withTimezone: true }),
  /** Last 30-second step accepted, so a code can't be used twice. */
  lastStep: bigint("last_step", { mode: "number" }).notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}).enableRLS();

/**
 * Supabase's own login code for a staff phone with an authenticator, kept for a few minutes
 * (encrypted) so the server can finish the Supabase sign-in after the authenticator code checks out.
 */
export const staffLoginRelay = pgTable("staff_login_relay", {
  phone: text("phone").primaryKey(),
  codeEnc: text("code_enc").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}).enableRLS();
