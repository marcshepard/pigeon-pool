# Test Suite Overview

The project has two test suites:

| Suite | Command | Framework |
|-------|---------|-----------|
| Backend | `pytest` (repo root) | pytest + FastAPI `TestClient` |
| Frontend E2E | `npm run test:e2e` (in `frontend/`) | Playwright (Chromium) |

Both suites run against the dev database configured in `backend/.env` and create/teardown their
own isolated test tenants. The tenant-switcher E2E check uses a read-only token for a real user
with multiple memberships. For full run commands and single-file runs, see
[docs/contributing.md](contributing.md); this doc covers test design.

The page-specific Results projection also has pure data regression tests. Run
`cd frontend && npx playwright test --config playwright.unit.config.ts`; these require no
browser, running server, or database. They cover explicit ties versus absent picks, live and
scheduled games, partial weeks, API totals/ranks/caps, older API payloads, and isolation from
the legacy Analytics rows.
For a read-only historical comparison, set `PP_RESULTS_SNAPSHOT` to a frozen JSON file containing
`picks` (the locked-week API rows including `has_pick`) and `leaderboard` (weekly leaderboard rows).
The optional Pigeon Pool regression checks all non-tie weeks for exact equality, the known HWH
Week 16 correction, and shared Analytics rows for every week. Do not commit production snapshots.

---

# Frontend E2E Test Design

## Architecture

**Global setup** (`e2e/global-setup.ts`) calls `python -m backend.cli setup-fe-tests`,
which creates a `_Test FE League` tenant with:
- One player: `_TestFE` (pigeon_number=1)
- One commissioner user: `_testfe@example.com / testpass`
- Lock times: the lowest scored week is locked (past); all other weeks use year-2099
  lock times (unlocked). Week 18 is always unlocked for pick submission.
- Writes `playwright/.test-state.json` with auth tokens and game IDs.

**Global teardown** (`e2e/global-teardown.ts`) calls `teardown-fe-tests`, which
deletes the tenant (cascading picks/players) and the state file.

**Auth injection** (`e2e/helpers/auth.ts`): `setAuthToken` injects a pre-minted JWT
into `localStorage` via `page.addInitScript` — tests start authenticated without
clicking through the login form.

## Spec files

| File | Tests | What it covers |
|------|-------|----------------|
| `auth.spec.ts` | 5 | Login success/failure, redirect, tenant name in app bar, tenant switcher |
| `picks.spec.ts` | 4 | Page loads, full submit via home-by-3 easter egg, lock rejection (API), alt-player (API) |
| `results.spec.ts` | 5 | Page loads, locked week table, picks/leaderboard API, unlocked week privacy |
| `display-names.spec.ts` | 2 | Default-off league prompt, Home-only banner, persistent dismissal, name editing/clearing, Results/YTD popovers, and mobile multi-pool scope |
| `admin.spec.ts` | 7 | Commissioner access, league rename, payouts, roster player, 401 on bad token, lock page, recurring deadlines and exception notice |
| `analytics.spec.ts` | 8 | Selectors, tabs, Your Picks table, Top 5 panel, pigeon selector, MNF/Top5 content, API |

## Design decisions

**No `role=tabpanel`**: Analytics uses conditional rendering (`{tab === 0 && <Component />}`),
not MUI `TabPanel`. Tests check for `<table>` (Your Picks) or MnfOutcomes/Top5 text (Top 5).

**No `waitForResponse` for week selection**: The test tenant has only one locked week
(the earliest week with real scored games). The analytics page defaults to that week on
mount, so the picks response fires before the test can register a listener. Tests verify
UI content directly instead.

**Pick submission via easter egg**: The submit button validates that every game in the
week has a pick. Week 2 has 16 real NFL games. The test double-clicks the "Enter picks"
heading to auto-fill all games as home by 3, then submits.

**Roster grid**: The Admin Roster page renders one read-only row per pigeon, with its owner and
additional-manager summary. Tests assert on the visible grid rather than opening the edit form.

**Cleanup via cascade**: Picks submitted during tests are not deleted explicitly. Global
teardown deletes the `_Test FE League` tenant, which cascades to players and picks.

---

# Backend Test Design

## Overview

The backend test suite lives in `tests/` and uses pytest against the dev database configured in `backend/.env`. Tests are organized by feature area:

| File | What it tests |
|------|---------------|
| `test_auth.py` | Login, `/auth/me`, tenant context switching, password reset |
| `test_display_names.py` | Per-membership names and dismissals, whitespace/validation, role and tenant isolation, prompt toggle, and no hidden identity fallback |
| `test_picks.py` | Pick submission, retrieval, lock enforcement, alt-player delegation |
| `test_results.py` | Leaderboard ranking, scoring correctness, YTD aggregation |
| `test_admin.py` | Aggregate roster management, primary/membership repair, league rename, payout config |
| `test_admin_locks.py` | Opt-in bulk deadlines, DST, early-kickoff exceptions, validation, and tenant isolation |
| `test_roster_validation.py` | Read-only roster integrity checks and orphan-user warning behavior |
| `test_tenant_isolation.py` | Data from Tenant A never leaks into Tenant B responses |

---

## Auth approach

### Pre-minted tokens (most tests)

Most tests receive a pre-built JWT `Authorization: Bearer <token>` header via one of three session-scoped fixtures:

| Fixture | Identity |
|---------|----------|
| `comm_headers` | Commissioner in Tenant A (`testcomm@pigeon.test`) |
| `member_headers` | Regular member in Tenant A (`testmember@pigeon.test`) |
| `tenant_b_headers` | Same commissioner user, but scoped to Tenant B |

These tokens are built in `conftest.py` by calling `make_session_token(player_id, tenant_id, email, uid=user_id)` directly — no HTTP call or password needed. The IDs come from the `test_data` fixture (the test tenants/users inserted at session start).

The `make_session_token()` helper is the same function the `/auth/login` endpoint uses internally to produce tokens, so the tokens are fully valid for the `current_user` FastAPI dependency (which does a DB lookup verifying `user_players + players + tenant_members`).

### Login endpoint test (one exception)

`test_auth.py::test_login_success` calls `POST /auth/login` with real credentials:
- email: `testcomm@pigeon.test`
- password: `testpass`

For this to work, `test_data` inserts the commissioner user with a bcrypt hash of `"testpass"`.
The member user gets a bcrypt hash of a discarded random provisioning token, matching production
new-user behavior even though tests authenticate that member with pre-minted sessions.

---

## Game data: the adaptive `scored_games` fixture

Tests that assert on leaderboard ranking or scoring output need games with final scores. The challenge is that the test suite must work in all three NFL-season states:

| Season state | What's in the DB |
|---|---|
| Post-season (most of the year) | Scored games exist |
| Mid-season | Partial week history of scored games |
| Pre-season / after reset | No scored games yet |

The `scored_games` session fixture handles this adaptively:

1. **Query first.** It runs `SELECT … FROM games WHERE kickoff_at <= now() AND home_score IS NOT NULL` (up to 10 rows).
2. **If scored games exist**, use those `game_id`s directly. No writes to the `games` table.
3. **If no scored games exist**, insert two synthetic games into week 1 (KC 21 BUF 14, LAR 10 SF 3) with `kickoff_at` in the past, and delete them at teardown.

This matters because of `v_picks_filled`, which uses a `CROSS JOIN` between players and games.
By reusing real `game_id`s when they exist, the fixture avoids adding unnecessary default-pick
rows for every player in the database.

### Submission week

Pick-submission tests need an **unlocked** game (one the server will accept new picks for). The fixture always inserts a synthetic game in week 17 (`TB vs NO`, `lock_at` year 2099) using `ON CONFLICT DO NOTHING`. This game is separate from the scoring weeks and is cleaned up at teardown.

### Lock times

The fixture sets `tenant_weeks` rows for the test tenants:
- Scored weeks → `lock_at = '2020-01-01'` (in the past → locked)
- Week 17 (submission week) → `lock_at = '2099-01-01'` (in the future → unlocked)

Tenant B gets the same locked weeks so isolation tests can call results endpoints.

---

## Pick insertion in locked weeks

Some tests need to insert picks directly into locked weeks (bypassing the `deny_picks_after_lock()` DB trigger) to set up scoring scenarios. The `insert_pick` fixture handles this:

```python
with cur.execute("SET LOCAL app.bypass_lock = 'on'"):
    # INSERT INTO picks ...
```

`SET LOCAL` scopes the bypass flag to the current transaction. The trigger already checks `current_setting('app.bypass_lock', true)` and skips enforcement when it's `'on'`.

The `pick_cleaner` fixture (function-scoped) collects `(player_id, game_id)` pairs and deletes them after each test, whether the test passes or fails.

---

## Scoring formula

`conftest.py` exports `expected_score(picked_home, predicted_margin, home_score, away_score, is_made=True)` which mirrors the `v_results` SQL view formula exactly:

```
actual_margin = home_score - away_score
pred          = predicted_margin if picked_home else -predicted_margin
diff          = abs(pred - actual_margin)
penalty       = 0    # correct side
            or 7    # wrong side (sign mismatch) or both zero
            or 100  # no pick (is_made=False)
score         = min(diff + penalty, 800)
```

Tests import this with `from conftest import expected_score` and use it to assert exact scores and rank orderings without hard-coding magic numbers.

---

## Tenant isolation

The `test_data` fixture creates:
- **Tenant A**: commissioner (`pigeon_number=1`), member (`pn=2`), alt (`pn=3`, no primary user)
- **Tenant B**: commissioner player (`pn=1`) — same user (`comm_uid`) as Tenant A's commissioner

This setup lets `test_tenant_isolation.py` verify that API responses are scoped per-tenant: picks, leaderboards, and admin pigeon lists from Tenant A never include Tenant B player IDs, and vice versa.

---

## Test data teardown

At session end, `test_data` runs:
```sql
DELETE FROM tenants WHERE tenant_id IN (tenant_a_id, tenant_b_id)  -- cascades
DELETE FROM users WHERE user_id IN (comm_uid, member_uid)
```

The tenants cascade-delete: `players → picks`, `tenant_members`, `tenant_weeks`. No orphan data is left behind.
