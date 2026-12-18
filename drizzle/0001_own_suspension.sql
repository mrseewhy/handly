-- Step 3 of docs/multi-tenancy.md: suspension moves from Better Auth's admin
-- plugin (banned / ban_reason) to our own columns. Existing suspensions are
-- copied across before 0002 drops the plugin's columns. (Hand-edited: the
-- UPDATE was added after generation.)
ALTER TABLE "auth"."user" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "auth"."user" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
UPDATE "auth"."user"
SET "suspended_at" = COALESCE("updated_at", now()),
    "suspended_reason" = COALESCE("ban_reason", 'Suspended by an administrator')
WHERE "banned" IS TRUE;