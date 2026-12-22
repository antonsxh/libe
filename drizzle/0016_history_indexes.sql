CREATE INDEX "blocks_task_idx" ON "blocks" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "pomodoro_runs_task_idx" ON "pomodoro_runs" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX "sessions_ended_idx" ON "sessions" USING btree ("ended_at");