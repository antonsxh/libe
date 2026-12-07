-- Done tasks leave the backlog: a task checked off without a day moves to the day it was done
-- (the session's TimeZone, which scripts/migrate.ts sets to the server's TZ), after that day's
-- list of its kind, in the order they were done. New check-offs do this themselves (`markDone`).
WITH "moved" AS (
	SELECT
		"id",
		"kind",
		("done_at" AT TIME ZONE current_setting('TimeZone'))::date AS "day",
		row_number() OVER (
			PARTITION BY "kind", ("done_at" AT TIME ZONE current_setting('TimeZone'))::date
			ORDER BY "done_at", "id"
		) AS "n"
	FROM "tasks"
	WHERE "day" IS NULL AND "done_at" IS NOT NULL
), "bottom" AS (
	SELECT "day", "kind", max("sort_order") AS "max"
	FROM "tasks"
	WHERE "day" IS NOT NULL
	GROUP BY "day", "kind"
)
UPDATE "tasks" SET "day" = "moved"."day", "sort_order" = coalesce("bottom"."max", -1) + "moved"."n"
FROM "moved" LEFT JOIN "bottom" ON "bottom"."day" = "moved"."day" AND "bottom"."kind" = "moved"."kind"
WHERE "tasks"."id" = "moved"."id";
