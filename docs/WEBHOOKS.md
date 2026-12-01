# Accountability webhooks (Labs)

libe can send its **daily and weekly review** to an AI agent that looks through them and talks
them over with you — for example a [T3 Code](https://github.com/pingdotgg/t3code) scheduled task
with the schedule **"On webhook"**. The feature is experimental: turn it on in
**Settings → Labs → Accountability webhooks**.

## What is sent, and when

| Event           | When                                         | Period                   |
| --------------- | -------------------------------------------- | ------------------------ |
| `daily_review`  | shortly after midnight (server `TZ`)         | yesterday                |
| `weekly_review` | shortly after midnight from Sunday to Monday | last Monday–Sunday       |
| `test`          | "Send test" in the webhook's sheet           | today so far (`partial`) |

Only the latest finished period is sent, and only if the webhook existed before it ended. If the
server is down at midnight, the review goes out when it is back (missed older periods are not
sent).

Every request:

- `POST` with `content-type: application/json` and the review as the body (`schema:
"libe.review.v1"`, see `buildReviewPayload` in `src/lib/webhooks.ts` for every field): the
  period, your daily goal and rest days, totals (logged time, quest vs Other, planned time,
  tasks planned/done/open, overdue count, goal days reached), each day, each quest (with its
  weekly budget), the period's tasks with planned and logged minutes, the overdue tasks and
  your streak. Minutes are whole numbers.
- `x-libe-event`: the event.
- `x-libe-delivery-id`: e.g. `daily_review:2026-11-30` — the same on every retry.
- `x-libe-signature`: `sha256=` + the hex HMAC-SHA256 of the raw body, keyed with the
  webhook's **signing secret** (shown in the webhook's sheet; "New secret" replaces it).

A `2xx` answer delivers the review. No answer, `408`, `409`, `425`, `429` and `5xx` are retried
after 1 min, 5 min, 15 min, 1 h and 3 h; any other status (redirects included) fails the
delivery. The sheet shows the latest deliveries.

## Where libe may send

By default only to **https** URLs whose host resolves to **public** addresses. If the receiver
runs on the same machine, in your LAN or over Tailscale, set on the libe server:

```sh
LIBE_WEBHOOK_ALLOW_PRIVATE=true   # also allows plain http
```

## Setting it up with T3 Code

T3 Code needs no T3 Connect for this as long as libe can reach the T3 Code server (same host,
LAN, Tailscale or your own reverse proxy).

1. In T3 Code: **Settings → Scheduled tasks → New**, schedule **On webhook**. Pick the project
   and model, destination **New thread each run** (each review gets its own thread) and, for a
   read-only review, the **Plan** interaction mode and a runtime mode that asks before acting.
2. Write the prompt around the payload, for example:

   ```
   You are my accountability partner. Review this libe {{body.event}} for
   {{body.period.from}}–{{body.period.to}}: what went well, what slipped (overdue tasks,
   missed goal days, quests behind their weekly budget) and one concrete suggestion for
   tomorrow. Keep it short; I'll go through it with you afterwards.

   {{body}}
   ```

3. Copy the task's webhook URL (`…/api/hooks/<task>/<token>`). If T3 Code shows only the path,
   put your server's address in front of it.
4. In libe: **Settings → Labs**, turn on **Accountability webhooks**, **Add webhook**, paste
   the URL. The new webhook's sheet shows its signing secret.
5. Back in T3 Code, turn on **Require signature**: header `x-libe-signature`, prefix
   `sha256=`, encoding `hex`, and paste the secret. Set the **Duplicate request key** to
   `{{headers.x-libe-delivery-id}}`, so a retried review never starts a second run.
6. **Send test** in libe. T3 Code answers `202` and starts a thread with today's review.

The payload contains your task titles, quest names and logged time. It goes only to the URLs
you add.
