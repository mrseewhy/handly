ALTER TYPE "public"."platform_audit_action" ADD VALUE 'staff_invited';--> statement-breakpoint
ALTER TYPE "public"."platform_audit_action" ADD VALUE 'staff_role_changed';--> statement-breakpoint
ALTER TYPE "public"."platform_audit_action" ADD VALUE 'staff_suspended';--> statement-breakpoint
ALTER TYPE "public"."platform_audit_action" ADD VALUE 'staff_restored';--> statement-breakpoint
ALTER TABLE "platform_audit_log" ALTER COLUMN "organization_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_audit_log" ALTER COLUMN "organization_slug" DROP NOT NULL;