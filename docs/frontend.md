# Frontend

React + TypeScript + Vite + MUI application.

## Directory structure

| Path | Contents |
|------|----------|
| `src/pages/` | Top-level page components (PicksAndResults, Analytics, YearToDatePage, Admin, etc.) |
| `src/pages/analytics/` | Analytics tab sub-components (YourPicks, Top5Playground, MnfOutcomes) |
| `src/hooks/` | Data-fetching hooks (useResults, useYtd, useSchedule, useAppCache, useAuth) |
| `src/backend/` | API fetch functions and shared types (`fetch.ts`, `types.ts`) |
| `src/components/` | Shared UI components |
| `src/auth/` | Auth context and useAuth hook |
| `src/utils/` | Pure utilities (resultsShaping.ts, etc.) |

## Key data flows

- **Mobile sign-in**: iOS and Android browsers show platform-specific Home Screen installation
  instructions at the bottom of the sign-in page. The prompt is hidden when the app is already
  running in standalone mode.
  `public/manifest.json` requests standalone launch with the pigeon logo; `index.html` also
  supplies the Apple web-app metadata for older iOS/iPadOS versions. Both the manifest and
  Apple touch icon reuse the existing 1024px `public/pigeon.png`; browsers resize it as needed.
  After deploying changes to installation metadata or icons, remove any existing Home Screen
  shortcut and add it again from Safari. Home Screen launch does not provide offline support.
- **Home feedback**: The centered feedback link opens an email to Marc with the current pigeon's
  name and active pool name prefilled; the message body retains a `<feedback>` placeholder.
- **Display names**: Avatar menu → “Display name…” opens the per-pool name dialog; leaving it
  blank keeps the person unnamed. “Applies only to <pool>” appears only for members of multiple
  pools. A Home-only invitation appears for unnamed members when the commissioner enables
  “Encourage members to add a display name” (off by default in every pool). Both × and “Don’t
  ask again” save a permanent dismissal for that membership; cancelling the dialog does not.
  Picks/Results and YTD fetch `/players/display-names` independently of scoring data. Pigeon
  names with shared names get a dotted underline and a keyboard/tap/click popover showing
  just the shared names and a close button. A screen-reader label identifies the pigeon.
  Names are omitted from CSV exports and printouts. Other table usages are unchanged.
- **Auth**: `useAuth` → JWT stored in localStorage → `Authorization: Bearer` header on every API call.
  Signing in, signing out, or switching tenants invalidates all in-memory application caches;
  tenant switching then reloads the page so cached results can never cross an auth context.
  Login failures remain generic and point first-time users to password reset. The reset form
  mirrors the backend's 8–128 character password policy.
- **Picks/Results**: `useResults(week)` fetches `/results/weeks/{week}/picks` and `/results/weeks/{week}/leaderboard`, then shapes via `resultsShaping.ts`. For tenant 1, the submission dialog keeps local picks distinct from CrowdSignal confirmation; a failure explains the retry/direct-submission fallback and displays the server HTTP status in its title.
  This page additionally projects the raw cached responses through `picksAndResultsShaping.ts`:
  explicit zero-margin picks (`has_pick=true`) display as `TIE`, with the database's seven-point
  penalty applied to their per-game score. Missing picks stay blank, and a completely unsubmitted
  week keeps its blank total. Submitted weeks use the API leaderboard's score and rank, including
  live scores, missing-pick penalties, and the 800-point display cap. This projection never changes
  shared cached rows or Analytics/YTD calculations. Older responses without `has_pick` retain
  zero-as-blank labels; deploy the additive backend API change before the frontend.
- **Analytics**: Both "Your Picks" and "Top 5" tabs consume the same `useResults` data, displayed differently. Sunday/Monday game classification for the MNF scenarios always uses the NFL's Pacific-time calendar, regardless of the viewer's timezone.
  The MNF table and both axes of the two-game grid collapse identical outcomes at the ends;
  `+` means that team's listed winning margin or greater, and `-` means that margin or less
  (including a tie or a loss).
- **YTD leaderboard**: `useYtd` fetches `/results/leaderboard` (all locked weeks concatenated)
- **Results/YTD tables**: Shared `DataGridLite` paints row stripes and sorted-header tints over
  an opaque paper background so scrolling content cannot bleed through pinned columns in either theme.
- **Schedule/games**: `useSchedule` and `useAppCache` fetch from `/schedule`
- **League administration**: `/admin` opens Settings by default, followed by Roster and Picks.
  Settings includes “Send pick deadline reminder emails,” saved per active league through
  `/admin/league`. Turning it off suppresses only deadline-day reminders for missing picks.
  The Roster page fetches the aggregate `/admin/pigeons` collection and renders a read-only table
  (responsive cards on small screens). New and Edit submit one complete pigeon aggregate; Delete
  uses a confirmation dialog. Successful POST/PUT responses replace the affected row locally,
  while failed mutations leave displayed state unchanged. The optional Notes and Status columns
  can be hidden from the Columns menu; visibility is stored in the browser per tenant. New and
  Delete are hidden once any week is locked.
- **Admin Locks & Picks page**: The week selector offers only not-yet-started weeks. For a week
  that has not locked yet it shows a pick-submission status list from `/admin/weeks/{week}/pick-status`
  (pigeon number, name, and a Submitted / Not submitted chip, with a filter defaulting to
  "Not submitted") — never the picks themselves, so the commissioner gains no preview of margins.
  Once a week has locked it shows the full picks grid from `/admin/weeks/{week}/picks`. See
  architecture.md "Pre-lock pick visibility".
  “Set New Lock Time” defaults to “This week only,” with a Pacific date/time field. The optional
  “This and future weeks” mode uses weekday, hour, minute, and AM/PM selectors instead of a date,
  repeating that Pacific weekday/time for this week and later unstarted weeks in this season.
  An inline preview explains midnight as the start of the selected day (the previous night),
  12 PM as noon, and 11:59 PM as the end of the day. The save button names the chosen weekday/time.
  The preview identifies the selected week and whether later weeks are included. Only the active
  league is affected, existing future lock times are replaced, and backend validation runs before
  saving any deadlines. Opening the dialog always resets to “This week only.” After a bulk save,
  a dismissible notice lists every skipped week, its unchanged Pacific lock time, and why it was
  skipped. Early-kickoff exceptions include the first game's Pacific day, date, and time.
- **Roster people fields**: Owner and additional managers are edited together with free-text email
  autocomplete over people already visible in the league roster. The owner is optional; a pigeon
  with no assigned people is displayed as “Not using the app.” Email text can be copied and pasted
  between the fields. On submission, the owner is removed from the additional-manager list; a
  former owner retains access only when explicitly added as a manager.
- **Roster notes**: The edit dialog includes a commissioner-only “Notes” field backed by
  `players.commissioner_notes`. The roster shows a 20-character preview and a copy action that
  copies the complete note. Notes are limited to 2,000 characters and never enter member-facing
  frontend data flows.
- **Default pigeon**: Users who manage more than one pigeon can choose “Set default pigeon…” from
  the avatar menu. This calls `PUT /me/primary-pigeon`; the dialog explains that the selection
  applies on the next sign-in because the current JWT is not replaced.

## Running locally

```bash
cd frontend
npm install
npm run dev       # http://localhost:5173
npm run build     # production build
npx tsc --noEmit  # type-check only
```
