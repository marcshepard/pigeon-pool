# Architecture

Design decisions behind the multi-tenant data model, auth, and background jobs. This is
the durable reference — for directory structure and frontend data flows see
[docs/frontend.md](frontend.md).

## Multi-tenancy data model

- **`tenants`** — one row per league/pool.
- **`tenant_members`** — tenant membership independent of player ownership: `(tenant_id, user_id)`,
  `role IN ('commissioner', 'member')`, `primary_player_id` (the user's default pigeon when
  they belong to more than one), `last_used_at` (drives auto-selecting a tenant on login).
  Preferred over a nullable `player_id` on `user_players` because a tenant admin who doesn't
  compete still needs a membership row. Every member currently must have a player — there's
  no non-competing-admin case yet; revisit if one comes up.
- **`players`** — stable `player_id` (numeric PK, independent of the display `pigeon_number`).
  `pigeon_number` is unique per tenant, not globally, and the old 68-pigeon cap is gone
  (`CHECK (pigeon_number >= 1)` only) — tenants can size their pool however they like, though
  there's no formal `max_players` setting to enforce a chosen size.
- **`user_players`** — links a login (`user_id`) to the player(s) it controls, with
  `role IN ('owner', 'manager', 'viewer')` for alt-pigeon management. A pigeon may be unclaimed
  when none of its participants use the app; otherwise it may have one owner and additional
  managers. Owner and manager currently grant the same application access; owner identifies the
  primary administrative contact. The database's partial unique index enforces at most one owner.
  The unused `viewer` role is preserved but is not exposed by roster management.
- **`picks`** — keyed by `player_id` (not `pigeon_number`).
- **`tenant_weeks`** — per-tenant lock time for each of the 18 global `weeks`. `weeks` itself
  (the week numbers and `default_lock_at` template) stays global — only lock time is
  tenant-specific, since every tenant runs the same NFL schedule but sets its own deadlines.
  A missing `tenant_weeks` row is treated as *unlocked* by the pick-lock trigger, which is why
  "Activate Season" (copying `default_lock_at` → `tenant_weeks`) is a required step before a
  tenant's picks should be trusted as gated.
  Commissioners can choose “This and future weeks” when changing a lock, selecting a weekday
  and clock time instead of a specific date. This repeats the Pacific weekday/time through the current
  season, including DST changes, and replaces later unstarted weeks' locks. Every target is
  validated before any writes; a missing schedule rejects the entire change. Weeks whose repeated
  deadline falls after their first kickoff are left unchanged while eligible weeks are updated.
  Started weeks and weeks whose repeated deadline is in the past are also left unchanged.
  Bulk updates return HTTP 200 with updated week numbers and exceptions, including each unchanged
  tenant deadline, first kickoff, and reason; single-week updates retain HTTP 204. Exceptions are
  logged and shown to the commissioner after saving. The authenticated tenant ID controls every
  upsert, never a request-supplied tenant ID.
  Global defaults and other tenants (including tenant 1) are untouched. This is a season bulk
  edit, not a persistent default for next season.
- **`players.season_status`** (`pending` / `active` / `out`) — tracks whether a returning
  pigeon is confirmed in for the season. Resets to `pending` for everyone on `reset-season`.
  **Purely informational and must stay that way**: it is only displayed/edited on the Roster
  tab and offered as a filter in the "get email addresses" dialog. No query anywhere may gate
  picks, scoring, standings, leaderboards, YTD, payouts, nag mail, or the admin pick-status
  list by it. If you find `season_status` affecting any of those, that is a bug.
- **`players.commissioner_notes`** — private free-text notes (up to 2,000 characters) available
  only through commissioner roster endpoints. Member-facing APIs, results, and emails do not
  expose them.
- **`tenant_payouts`** — `(tenant_id, place, points)`, one row per paying finish position.
  Commissioner-configurable via League Settings; the "top N places pay" count (rows with
  `points > 0`) is derived from this table across analytics/YTD/About.
- **`tenants.pigeons_can_rename`** (default `true`) — whether a pigeon's owner/manager can
  rename it themselves via `PATCH /players/{player_id}/name` (avatar menu → "Rename
  pigeon…"), instead of asking the commissioner to do it via the Roster tab. Gated by the
  same `role IN ('owner','manager')` check picks submission already uses — commissioners
  can always rename any pigeon via the Roster tab regardless of this setting. Name is
  validated to 1-30 printable characters, trimmed of leading/trailing whitespace.
- **`tenants.picks_open`** (default `true`) — whether members can enter picks. Commissioners
  control it from League Settings; when closed, the picks UI is replaced by a warning and
  pick submissions are rejected by the API.
- **`tenants.tuesday_reminders_enabled`** (default `true`, legacy column name) — whether the league receives
  missing-picks reminder emails on its deadline day. Commissioners can turn it off in League Settings;
  Sunday and Monday emails and pick deadlines are unaffected. Existing and new leagues start
  enabled. To suppress Andy's reminders, select tenant 1, turn off “Send pick deadline reminder
  emails,” and save.
- **Legacy Andy/CrowdSignal survey sync** — tenant 1's CrowdSignal site is the official source
  of truth for picks; this app is an optional entry point and local cache. The app deliberately
  commits local picks first, then submits them to CrowdSignal. If that external submission fails,
  the local picks remain saved but are not confirmed for scoring. The tenant-1 submission dialog
  advises users to retry in a few minutes, then submit directly to CrowdSignal if needed; its title
  includes the server HTTP status for troubleshooting. A CrowdSignal attempt has a 150-second
  deadline and waits no more than 75 seconds for the single-submission queue. Its database reload is
  scoped by the authenticated `tenant_id` and stable `player_id`; tenant-local `pigeon_number` is
  used only as a field in the external survey submission. Acting for an owned/managed pigeon is
  restricted to the active tenant. The reciprocal Wednesday XLSX import is tenant-1-only and
  resolves spreadsheet pigeon numbers through a tenant-1 player map before upserting picks.

## Auth & sessions

### Optional display names

Display names belong to `tenant_members`, so the same person can share a different name or
remain unnamed in each pool. `PUT /me/display-name` edits only the authenticated person's active
membership; commissioners cannot set another person's name. Values are trimmed, limited to 40
printable characters, and stored as NULL when blank. No name is populated automatically.

`GET /players/display-names` requires authentication and returns only non-empty names for owners
and managers assigned to pigeons in the active tenant. It exposes pigeon numbers and shared
names only, with no user IDs, emails, viewer assignments, or counts of unnamed managers.
These names stay out of results/scoring payloads, CSV exports, printed tables, and emails.

`tenants.display_name_prompt_enabled` defaults to **false** for both existing and new pools.
Commissioners can opt in through League Settings. This controls only the Home invitation;
editing and viewing voluntarily shared names remains available when prompting is off.
`POST /me/display-name-prompt/dismiss` persists `display_name_prompt_dismissed` on the active
membership across devices. Saving the name field (including deliberately leaving it blank)
also dismisses the prompt; clearing a previously shared name never restarts it.

### Sessions

- JWT claims: `sub` = `player_id`, `tid` = `tenant_id`, `uid` = `user_id`. No `adm` claim —
  role is derived by joining `tenant_members` on `(tid, uid)` at request time, not baked into
  the token.
- There is no global-admin concept. `tenant_members.role = 'commissioner'` gates commissioner
  (League Settings) routes via `require_admin`; everyone else is `'member'`.
- Login auto-selects the tenant with the most recent `tenant_members.last_used_at` for that
  user, falling back to any tenant they belong to.
- `POST /auth/select-context` validates membership in the requested tenant, issues a new
  token scoped to it, and updates `last_used_at`. The frontend's tenant switcher calls this
  then does a full `window.location.reload()` so every page re-fetches against the new
  tenant — simple and correct, but jarring; a cache-invalidation approach without the reload
  is deferred.
- `PUT /me/primary-pigeon` lets a user choose another pigeon they own or manage as the default
  for future sessions. It updates `tenant_members.primary_player_id` but deliberately does not
  replace existing JWTs, so an already-open session may continue using its current pigeon.

## Roster administration

Commissioner roster changes use a pigeon aggregate rather than separate pigeon and user
workflows:

| Method | Endpoint | Behavior |
|--------|----------|----------|
| `GET` | `/admin/pigeons` | Returns each pigeon with its owner, additional managers, status, and per-person primary flags. |
| `POST` | `/admin/pigeons` | Creates a pigeon plus all owner/manager relationships in one transaction. |
| `PUT` | `/admin/pigeons/{player_id}` | Replaces the pigeon's name, status, owner, and manager set in one transaction. |
| `DELETE` | `/admin/pigeons/{player_id}` | Deletes a preseason pigeon and repairs affected memberships and primaries. |

Pigeon numbers are display/order values assigned by the server. Creation fills the lowest
available positive number; deletion leaves a gap until a later create fills it. Mutation routes
always use stable `player_id` values.

When supplied, owner and manager emails are resolved against the global case-insensitive user
identity. A new account is created when there is no match; otherwise the existing account is
linked into the active tenant. An ownerless pigeon with no managers creates no user or membership.
New memberships receive the `member` role, while an existing role—including `commissioner`—is
preserved. Roster operations never delete global `users` rows or relationships in another tenant.

The submitted optional owner and manager lists are the complete desired state. Clearing an owner
removes that assignment; changing the owner does not implicitly preserve the former owner as a
manager. If the new owner was an additional manager, that relationship becomes owner so the person
is not listed twice. Commissioner notes are part of the same aggregate.

After each mutation, a user's existing primary remains unchanged if it is still assigned. If it
was removed, the lowest-numbered remaining owned/managed pigeon becomes primary. An ordinary
member with no remaining assignment is removed from that tenant only. A mutation that would
remove any commissioner's final pigeon assignment is rejected. Each mutation is atomic and
tenant-scoped; simultaneous edits of the same pigeon use last-write-wins behavior.

The obsolete split `/admin/users` workflow and partial admin pigeon `PATCH` endpoint were removed.
The member-facing pigeon-name endpoint remains separate because it has different authorization.

### Pre-lock pick visibility

No one — commissioner included — may see another pigeon's pick contents before a week locks,
because the last person to submit would otherwise gain an unfair preview. The player-facing
results endpoints and `GET /admin/weeks/{week}/picks` all read `v_week_picks_with_names`, whose
`WHERE tw.lock_at <= now()` clause enforces this.

So the commissioner can still chase down non-submitters, `GET /admin/weeks/{week}/pick-status`
returns one row per pigeon with a `submitted` boolean and **no pick contents** — safe to call
before lock. `submitted` is true only when the pigeon has a pick for every game that week; a
partial set (which the pick-entry UX should never produce) counts as not submitted. The admin
Locks & Picks page shows this status list for a not-yet-locked week and the full picks grid once
the week has locked.

Before deploying roster changes, run the read-only integrity validator:

```bash
python -m backend.cli validate-rosters
python -m backend.cli validate-rosters --tenant 2
python -m backend.cli validate-rosters --json
```

It reports invalid owner counts, memberships, assignments, primary pigeons, roles, pigeon fields,
and missing commissioners. Orphaned global users are informational warnings only. The command
never repairs or deletes data and exits nonzero only when integrity errors are present.

## Tenant onboarding (curated-pool model)

- **No self-registration.** A commissioner always creates users; a user with no tenant is a
  setup error, not a UX state.
- **League bootstrap creates its commissioner.** `create-league` creates the global commissioner
  user when it does not exist; the commissioner sets their password through "Forgot Password"
  before first login.
- **No invite email.** New users go to the site and use "Forgot Password" to set their
  password before first login — avoids spam-folder issues with transactional email from a
  new domain, and keeps the CLI-driven onboarding simple.
- **Provisioned credentials are never shared.** Every user-creation path stores a bcrypt hash of
  an independently generated high-entropy token that is immediately discarded. Login verifies
  bcrypt only. A user establishes their first known password through "Forgot Password"; reset
  passwords must be 8–128 characters.
- **Tenant creation is CLI-only**, run by the operator (`list-leagues` / `create-league` /
  `delete-league` — see README's CLI reference for usage). No API endpoint exists, so there's
  no auth surface to protect; sufficient for a curated-pool model where leagues aren't
  self-serve.

## Database schema management

Alembic revisions in `backend/migrations/versions/` are the sole source of truth for database
structure. The application uses SQLAlchemy for connections but has no declarative schema metadata,
so revisions are handwritten rather than autogenerated. Published revisions are immutable and
self-contained; schema changes are never loaded from separate mutable SQL files.

The migration graph must have exactly one head. CI constructs a disposable local PostgreSQL
database from Alembic base to head, validates the resulting schema, and runs the backend suite
against it. The VS Code backend task advances the persistent development database through the
serialized migration runner before starting Uvicorn.

Azure's process startup has a distinct, fail-closed migration phase before Uvicorn. The runner
takes a PostgreSQL advisory lock, so concurrent App Service instance starts cannot apply the graph
at the same time. It upgrades to `head`, releases the lock, and only then starts the web process.
The deployment workflow verifies that `/ping` becomes healthy. This keeps the database operation
inside Azure's approved PostgreSQL network path while making a normal merge to `main` sufficient
to deploy both the revision and the application code.

Migrations should use expand-and-contract changes so the previous backend remains compatible during
deployment. Application rollback normally leaves additive schema changes in place. A destructive
database rollback is a restore operation, not an automatic Alembic downgrade. If the App Service is
later scaled beyond the current B1 topology or moved to deployment slots, revisit the release
orchestration and health verification while retaining database-level serialization.

The Alembic cutover was verified on August 31, 2026. Desktop, laptop, and Azure were enrolled at
baseline revision `0001`, then each applied the harmless real revision `0002` through normal
backend startup and reported `0002 (head)`. The obsolete SQL-file workflow and arbitrary SQL CLI
were removed after that end-to-end proof.

## Scheduler

ESPN schedule, score, and kickoff syncs request `dates=YYYY&seasontype=N&week=W`.
The season year comes from the calendar or stored kickoff dates (January/February
belong to the previous year's season), and the season type comes from configuration.
Responses must identify the requested season, type, and week before any games are
written. Do not substitute `year=` (previously ignored by ESPN) or date ranges
(observed returning HTTP 400 in September 2026).

Kickoff times refresh once per Pacific calendar day after the configured kickoff-sync hour.
The refresh covers exactly one week: the earliest week containing a game whose status is not
final. Once all games in that week are final, the next run advances to the next unfinished week;
if all games are final, it does nothing. Week selection uses global game completion, independent
of tenant deadlines and local dates. Score polling
and Sunday/Monday scheduler gates still use the latest locked week across tenants; deadlines
remain bounded by each week's first kickoff. Pick warning emails run at 5 PM Pacific on each
league's deadline day and only include tenants with reminders enabled whose deadline is still
in the future on that Pacific date. A Wednesday deadline therefore receives a Wednesday reminder,
not a Tuesday reminder. Completed jobs are gated by Pacific calendar day, so Tuesday's run does
not suppress Wednesday's run; repeat heartbeats on the same day do not resend. Deadlines at or
before 5 PM receive no reminder. The legacy `email_tue_warn`, `PP_TUE_WARNING_HOUR`, and
`tuesday_reminders_enabled` names remain for CLI/configuration and schema compatibility.

The backend runs an in-process asyncio scheduler (1-minute heartbeat) for score sync, kickoff
sync, and weekly emails, rather than an external trigger service:

- The `scheduler_runs` table plus PostgreSQL advisory locks already prevent double-runs across
  concurrent instances.
- The background task is essentially idle (sleeping) except during game windows, so the B1
  App Service tier overhead is negligible.
- An external trigger would add operational complexity (authenticated endpoint, external cron
  service, separate log aggregation) for a problem already solved in-process.

Weekly email jobs (`run_email_sun` / `run_email_mon` / `run_email_tue_warn`) loop per tenant
and filter recipients by `tenant_id` — required once a second tenant exists, since the
underlying queries (`tenant_weeks`, `v_weekly_leaderboard`, recipient lists) are otherwise
tenant-agnostic. Recipient helpers distinguish an omitted player scope (all players) from an
empty scope (no recipients), so a tenant with no missing picks cannot fall through to a global
email list.

Monday wrap-ups remind recipients to enter next week's picks. Tenant 1's deadline keeps the
upcoming lock's Pacific day and date, but advertises "5 PM Pacific Time" instead of the actual
lock time (for example, "Tuesday, Oct 6 at 5 PM Pacific Time"). Its Tuesday reminder
states that recipients missed that deadline but may still submit quickly because it will be held
open a couple more hours. These are email-text overrides only (HTML and plain text); actual pick
locking, reminder scheduling, and other tenants' displayed deadlines still use existing behavior.

Bulk emails send sequential batches of at most 49 BCC recipients plus the fixed To address,
keeping each request within Azure's default 50-recipient limit. Placeholder addresses are removed
before batching. Successful batches log their number and recipient count; failures log the batch
number, exception type, HTTP status when available, and error details. Sending stops at the first
failed batch and returns false; earlier batches may already have sent. No application retries are
performed. The scheduler still records completion when a job returns normally, even if a tenant
send returned false; `run ok` alone does not establish that all emails sent.

## Known limitations / out of scope

- **Seasons**: `weeks` (1–18) and `games` implicitly represent one NFL season shared by every
  tenant. Multiple tenants running different seasons simultaneously isn't modeled. Season
  transition (archive → wipe → resync) is the `reset-season` CLI command — see the
  [README's CLI reference](../README.md#cli-reference). A formal `season_id` to keep multiple
  seasons live at once is a future iteration if it's ever needed.
- **Pool size**: no formal `max_players` per tenant, even though the schema no longer caps at 68.
- **Tenant switch reload**: see Auth & sessions above.
- **`season_status` not enforced**: see Multi-tenancy data model above.
