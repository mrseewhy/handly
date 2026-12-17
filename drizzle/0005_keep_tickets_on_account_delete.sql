ALTER TABLE "tickets" DROP CONSTRAINT "tickets_creator_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "tickets" ALTER COLUMN "creator_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_creator_id_user_id_fk" FOREIGN KEY ("creator_id") REFERENCES "auth"."user"("id") ON DELETE set null ON UPDATE no action;