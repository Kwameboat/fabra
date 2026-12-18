ALTER TABLE "catalog_products" ADD COLUMN "seller_name" text;--> statement-breakpoint
ALTER TABLE "catalog_products" ADD COLUMN "trusted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "catalog_products" ADD COLUMN "price_tiers" jsonb DEFAULT '[]'::jsonb NOT NULL;