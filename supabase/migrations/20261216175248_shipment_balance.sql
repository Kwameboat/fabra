ALTER TABLE "shipment_items" ADD COLUMN "balance_raised_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "shipment_items" ADD COLUMN "measured_at" timestamp with time zone;