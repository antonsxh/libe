CREATE TABLE "task_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"quest_id" uuid,
	"kind" "task_kind" NOT NULL,
	"title" text NOT NULL,
	"duration_min" integer,
	"recurrence_rule" text NOT NULL,
	"start_day" date NOT NULL,
	"end_day" date,
	"skipped_days" date[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_series_kind_quest_chk" CHECK (("task_series"."kind" = 'quest' AND "task_series"."quest_id" IS NOT NULL) OR ("task_series"."kind" = 'other' AND "task_series"."quest_id" IS NULL)),
	CONSTRAINT "task_series_duration_chk" CHECK ("task_series"."duration_min" IS NULL OR "task_series"."duration_min" > 0)
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "occurrence_day" date;--> statement-breakpoint
ALTER TABLE "task_series" ADD CONSTRAINT "task_series_quest_id_quests_id_fk" FOREIGN KEY ("quest_id") REFERENCES "public"."quests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_series_id_task_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."task_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_series_occurrence_idx" ON "tasks" USING btree ("series_id","occurrence_day");--> statement-breakpoint
ALTER TABLE "tasks" DROP COLUMN "recurrence_rule";