CREATE TABLE "catalog_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform" "platform" NOT NULL,
	"product_id" text NOT NULL,
	"title_en" text NOT NULL,
	"image" text NOT NULL,
	"price_fen" integer NOT NULL,
	"moq" integer DEFAULT 1 NOT NULL,
	"seller_rating" numeric(3, 2),
	"provider" text NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"times_seen" integer DEFAULT 1 NOT NULL,
	"tsv" "tsvector" GENERATED ALWAYS AS (to_tsvector('english', title_en)) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catalog_products" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "catalog_searches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"query_key" text NOT NULL,
	"provider" text NOT NULL,
	"result_count" integer NOT NULL,
	"searched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "catalog_searches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_products_platform_product_uq" ON "catalog_products" USING btree ("platform","product_id");--> statement-breakpoint
CREATE INDEX "catalog_products_tsv_idx" ON "catalog_products" USING gin ("tsv");--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_searches_query_uq" ON "catalog_searches" USING btree ("query_key");