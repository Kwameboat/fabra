CREATE TYPE "public"."duty_proposal_status" AS ENUM('pending', 'approved', 'rejected', 'superseded');--> statement-breakpoint
CREATE TABLE "duty_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid,
	"country" text NOT NULL,
	"item_category" text NOT NULL,
	"components" jsonb NOT NULL,
	"old_components" jsonb,
	"summary" text NOT NULL,
	"status" "duty_proposal_status" DEFAULT 'pending' NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "duty_proposals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "duty_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"url" text NOT NULL,
	"label" text NOT NULL,
	"country" text DEFAULT 'GH' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_hash" text,
	"last_text" text,
	"last_checked_at" timestamp with time zone,
	"last_changed_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "duty_sources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "duty_proposals" ADD CONSTRAINT "duty_proposals_source_id_duty_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."duty_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "duty_proposals" ADD CONSTRAINT "duty_proposals_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "duty_proposals_status_idx" ON "duty_proposals" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "duty_sources_url_uq" ON "duty_sources" USING btree ("url");--> statement-breakpoint
-- Official GRA pages the daily duty watcher reads. Staff can add or switch off sources in /admin.
INSERT INTO "duty_sources" ("url", "label") VALUES
	('https://gra.gov.gh/customs/customs-tariffs-and-levies/', 'GRA: Customs tariffs and levies'),
	('https://gra.gov.gh/domestic-tax/tax-types/vat-on-imports-and-exports/', 'GRA: VAT on imports and exports')
ON CONFLICT DO NOTHING;
