-- Cache invalidation for the streak base (#lib/server/streak.ts): a monotone counter that a
-- row-level trigger on `sessions` bumps whenever a *completed* row is inserted, edited or
-- deleted, so a primary-key read replaces the aggregate fingerprint as the cache key. Row-level
-- triggers also fire on foreign-key cascade deletes (task and quest removal). Pausing,
-- resuming or starting a running timer touches no completed row and does not bump.
create function bump_data_version() returns trigger as $$
begin
	insert into data_versions (name, version)
	values ('sessions', 1)
	on conflict (name) do update set version = data_versions.version + 1;
	return null;
end;
$$ language plpgsql;

-- One trigger per operation: a DELETE trigger's WHEN may not reference NEW (and an INSERT's
-- may not reference OLD), so the combined form cannot express this in one clause.
create trigger sessions_version_insert
	after insert on sessions
	for each row
	when (new.state = 'completed')
	execute function bump_data_version();

create trigger sessions_version_update
	after update on sessions
	for each row
	when (new.state = 'completed' or old.state = 'completed')
	execute function bump_data_version();

create trigger sessions_version_delete
	after delete on sessions
	for each row
	when (old.state = 'completed')
	execute function bump_data_version();

-- TRUNCATE has no per-row OLD/NEW, so it gets its own statement-level trigger.
create trigger sessions_version_truncate
	after truncate on sessions
	for each statement execute function bump_data_version();