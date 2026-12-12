CREATE TABLE "scan_token_views" (
	"scan_id" text PRIMARY KEY NOT NULL,
	"repo_id" text NOT NULL,
	"source_ordinal" integer NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scan_token_views" ADD CONSTRAINT "scan_token_views_scan_id_scans_scan_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("scan_id") ON DELETE cascade ON UPDATE no action;