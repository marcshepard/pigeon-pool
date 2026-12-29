/**
 * Data types returned from the backend API
 */

// ---- Narrowing helpers ----
function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
function isString(x: unknown): x is string {
  return typeof x === "string";
}
function isNumber(x: unknown): x is number {
  return typeof x === "number" && Number.isFinite(x);
}
function isBoolean(x: unknown): x is boolean {
  return typeof x === "boolean";
}

// =============================
// Generic types
// =============================
// ---- Generic API error wrapper (optional) ----
export class ApiError {
  detail: string;

  constructor(data: unknown) {
    if (!isRecord(data) || !isString(data.detail)) {
      throw new DataValidationError("Invalid ApiError data");
    }
    this.detail = data.detail;
  }
}

export class DataValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DataValidationError";
  }
}

// ---- Ok ----
export class Ok {
  ok: true;

  constructor(data: unknown) {
    if (!isRecord(data) || data.ok !== true) {
      throw new DataValidationError("Invalid Ok response");
    }
    this.ok = true;
  }
}

// =============================
// Login types
// =============================
export class SessionInfo {
  expires_at: string;

  constructor(data: unknown) {
    if (!isRecord(data) || !isString(data.expires_at)) {
      throw new DataValidationError("Invalid SessionInfo data");
    }
    this.expires_at = data.expires_at;
  }
}


// ---- Me (result of /auth/me or /auth/login) ----
export interface AltPigeon {
  player_id: number;
  pigeon_number: number;
  pigeon_name: string;
}

export interface TenantInfo {
  tenant_id: number;
  name: string;
  role: "commissioner" | "member";
  pigeons_can_rename: boolean;
  picks_open: boolean;
  tuesday_reminders_enabled: boolean;
  display_name_prompt_enabled: boolean;
}

export class PigeonDisplayNames {
  pigeon_number: number;
  display_names: string[];

  constructor(data: unknown) {
    if (!isRecord(data) || !isNumber(data.pigeon_number) ||
        !Array.isArray(data.display_names) || !data.display_names.every(isString)) {
      throw new DataValidationError("Invalid pigeon display names");
    }
    this.pigeon_number = data.pigeon_number;
    this.display_names = data.display_names;
  }
}

// ---- Me (result of /auth/me or /auth/login) ----
export class Me {
  player_id: number;
  pigeon_number: number;
  pigeon_name: string;
  email: string;
  is_admin: boolean;
  tenant_id: number;
  session: SessionInfo;
  display_name: string | null;
  display_name_prompt_dismissed: boolean;

  /** Additional pigeons this user can manage (excludes the active one). */
  alternates: AltPigeon[];

  /** All tenants the user belongs to (for tenant switching). */
  available_tenants: TenantInfo[];

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid Me payload (not an object)");

    const { player_id, pigeon_number, pigeon_name, email, is_admin, tenant_id, session, alt_pigeons, available_tenants } = data;

    if (!isNumber(player_id)) throw new DataValidationError("player_id must be number");
    if (!isNumber(pigeon_number)) throw new DataValidationError("pigeon_number must be number");
    if (!isString(pigeon_name)) throw new DataValidationError("pigeon_name must be string");
    if (!isString(email)) throw new DataValidationError("email must be string");
    if (!isBoolean(is_admin)) throw new DataValidationError("is_admin must be boolean");
    if (!isNumber(tenant_id)) throw new DataValidationError("tenant_id must be number");
    if (!isRecord(session)) throw new DataValidationError("session must be object");

    this.player_id = player_id;
    this.pigeon_number = pigeon_number;
    this.pigeon_name = pigeon_name;
    this.email = email;
    this.is_admin = is_admin;
    this.tenant_id = tenant_id;
    this.session = new SessionInfo(session);
    if (data.display_name != null && !isString(data.display_name)) {
      throw new DataValidationError("display_name must be string|null");
    }
    if (data.display_name_prompt_dismissed !== undefined && !isBoolean(data.display_name_prompt_dismissed)) {
      throw new DataValidationError("display_name_prompt_dismissed must be boolean");
    }
    this.display_name = data.display_name ?? null;
    this.display_name_prompt_dismissed = data.display_name_prompt_dismissed ?? false;

    // alternates is optional (e.g., /auth/login may not include it)
    this.alternates = [];
    if (alt_pigeons !== undefined) {
      if (!Array.isArray(alt_pigeons)) {
        throw new DataValidationError("alternates must be an array");
      }
      const parsed: AltPigeon[] = [];
      for (const a of alt_pigeons) {
        if (!isRecord(a)) throw new DataValidationError("alternate must be an object");
        const { player_id: apid, pigeon_number: apn, pigeon_name: apname } = a;
        if (!isNumber(apid)) throw new DataValidationError("alternate.player_id must be number");
        if (!isNumber(apn)) throw new DataValidationError("alternate.pigeon_number must be number");
        if (!isString(apname)) throw new DataValidationError("alternate.pigeon_name must be string");
        parsed.push({ player_id: apid, pigeon_number: apn, pigeon_name: apname });
      }
      this.alternates = parsed;
    }

    // available_tenants is optional on login responses; populated by /auth/me
    this.available_tenants = [];
    if (available_tenants !== undefined) {
      if (!Array.isArray(available_tenants)) {
        throw new DataValidationError("available_tenants must be an array");
      }
      for (const t of available_tenants) {
        if (!isRecord(t) || !isNumber(t.tenant_id) || !isString(t.name) || !isString(t.role) || !isBoolean(t.pigeons_can_rename) || !isBoolean(t.picks_open) || !isBoolean(t.tuesday_reminders_enabled)) {
          throw new DataValidationError("available_tenants[] entry is invalid");
        }
        this.available_tenants.push({
          tenant_id: t.tenant_id as number,
          name: t.name as string,
          role: t.role as "commissioner" | "member",
          pigeons_can_rename: t.pigeons_can_rename as boolean,
          picks_open: t.picks_open as boolean,
          tuesday_reminders_enabled: t.tuesday_reminders_enabled as boolean,
          display_name_prompt_enabled: t.display_name_prompt_enabled === true,
        });
      }
    }
  }

  /** Convenience: true if the user can switch to another pigeon. */
  get canSwitchPigeon(): boolean {
    return this.alternates.length > 0;
  }

  get activeTenant(): TenantInfo | undefined {
    return this.available_tenants.find((t) => t.tenant_id === this.tenant_id);
  }

  get canSwitchTenant(): boolean {
    return this.available_tenants.length > 1;
  }
}

// ---- Request payload classes (for convenience) ----
export class LoginPayload {
  email?: string;
  pigeon_number?: number;
  password: string;

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid LoginPayload (not an object)");
    if (!isString(data.password)) throw new DataValidationError("password is required");

    if (!data.email && !data.pigeon_number) {
      throw new DataValidationError("Provide either email or pigeon_number");
    }
    if (data.email !== undefined && !isString(data.email)) {
      throw new DataValidationError("email must be string");
    }
    if (data.pigeon_number !== undefined && !isNumber(data.pigeon_number)) {
      throw new DataValidationError("pigeon_number must be number");
    }

    this.email = data.email as string | undefined;
    this.pigeon_number = data.pigeon_number as number | undefined;
    this.password = data.password as string;
  }
}

export class PasswordResetRequest {
  email: string;

  constructor(data: unknown) {
    if (!isRecord(data) || !isString(data.email)) {
      throw new DataValidationError("Invalid PasswordResetRequest");
    }
    this.email = data.email;
  }
}

export class PasswordResetConfirm {
  token: string;
  new_password: string;

  constructor(data: unknown) {
    if (!isRecord(data) || !isString(data.token) || !isString(data.new_password)) {
      throw new DataValidationError("Invalid PasswordResetConfirm");
    }
    this.token = data.token;
    this.new_password = data.new_password;
  }
}

// =============================
// Game schedule types
// =============================

/** Which weeks are most interesting to the user */
export type WeekState =
  "scheduled" |          // Between when the picks lock (EOD Tue) and TNF kickoff
  "in_progress" |        // Between TNF kickoff and the MNF
  "final";               // Between MNF and when the picks lock

export class CurrentWeek {
  week: number;                   // Current week number
  status: WeekState;              // State of the current week
  any_locked: boolean;            // False before any week has ever locked (week is a 1-fallback, not an actual lock)

  constructor(data: unknown) {
    if (!isRecord(data)) {
      throw new DataValidationError("Invalid CurrentWeek payload (not an object)");
    }
    this.week = Number(data.week);
    this.status = data.status as WeekState;
    this.any_locked = Boolean(data.any_locked);
  }
}

/** Game row as returned by GET /schedule/{week_number}/games */
export class Game {
  game_id: number;
  week_number: number;
  kickoff_at: string; // ISO string from the API (UTC)
  home_abbr: string;
  away_abbr: string;
  status: "scheduled" | "in_progress" | "final";
  home_score: number | null;
  away_score: number | null;

  constructor(data: unknown) {
    if (!isRecord(data)) {
      throw new DataValidationError("Invalid Game payload (not an object)");
    }
    const {
      game_id,
      week_number,
      kickoff_at,
      home_abbr,
      away_abbr,
      status,
      home_score,
      away_score,
    } = data;
    if (!isNumber(game_id)) throw new DataValidationError("game_id must be number");
    if (!isNumber(week_number)) throw new DataValidationError("week_number must be number");
    if (!isString(kickoff_at)) throw new DataValidationError("kickoff_at must be string");
    if (!isString(home_abbr)) throw new DataValidationError("home_abbr must be string");
    if (!isString(away_abbr)) throw new DataValidationError("away_abbr must be string");
    if (status !== "scheduled" && status !== "in_progress" && status !== "final") {
      throw new DataValidationError("status must be 'scheduled', 'in_progress', or 'final'");
    }
    if (home_score !== null && !isNumber(home_score)) {
      throw new DataValidationError("home_score must be number or null");
    }
    if (away_score !== null && !isNumber(away_score)) {
      throw new DataValidationError("away_score must be number or null");
    }
    this.game_id = game_id;
    this.week_number = week_number;
    this.kickoff_at = kickoff_at;
    this.home_abbr = home_abbr;
    this.away_abbr = away_abbr;
    this.status = status;
    this.home_score = home_score;
    this.away_score = away_score;
  }
}

// =============================
// Picks types
// =============================
// ---- Picks API types ----
export class PickIn {
  game_id: number;
  picked_home: boolean;
  predicted_margin: number;

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid PickIn payload (not an object)");
    if (!isNumber(data.game_id)) throw new DataValidationError("game_id must be number");
    if (!isBoolean(data.picked_home)) throw new DataValidationError("picked_home must be boolean");
    if (!isNumber(data.predicted_margin) || data.predicted_margin < 0) throw new DataValidationError("predicted_margin must be non-negative number");
    this.game_id = data.game_id;
    this.picked_home = data.picked_home;
    this.predicted_margin = data.predicted_margin;
  }
}

export class PickOut {
  pigeon_number: number;
  game_id: number;
  picked_home: boolean;
  predicted_margin: number;
  created_at: string | null; // ISO string from the API (UTC), or null if no pick submitted

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid PickOut payload (not an object)");
    if (!isNumber(data.pigeon_number)) throw new DataValidationError("pigeon_number must be number");
    if (!isNumber(data.game_id)) throw new DataValidationError("game_id must be number");
    if (!isBoolean(data.picked_home)) throw new DataValidationError("picked_home must be boolean");
    if (!isNumber(data.predicted_margin)) throw new DataValidationError("predicted_margin must be number");
    if (!(isString(data.created_at) || data.created_at === null)) throw new DataValidationError("created_at must be string or null");
    this.pigeon_number = data.pigeon_number;
    this.game_id = data.game_id;
    this.picked_home = data.picked_home;
    this.predicted_margin = data.predicted_margin;
    this.created_at = data.created_at;
  }
}

export class PicksBulkIn {
  week_number: number;
  picks: PickIn[];

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid PicksBulkIn payload (not an object)");
    if (!isNumber(data.week_number) || data.week_number < 1 || data.week_number > 18) throw new DataValidationError("week_number must be 1-18");
    if (!Array.isArray(data.picks)) throw new DataValidationError("picks must be array");
    // Check for duplicate game_id
    const seen = new Set<number>();
    this.picks = data.picks.map((p) => {
      const pick = new PickIn(p);
      if (seen.has(pick.game_id)) throw new DataValidationError(`Duplicate game_id ${pick.game_id} in picks`);
      seen.add(pick.game_id);
      return pick;
    });
    this.week_number = data.week_number;
  }
}

// =============================
// Results / Leaderboard types
// =============================

/** Read-only pick row for a locked week (joined with game metadata). */
export class WeekPicksRow {
  pigeon_number: number;
  pigeon_name: string;
  game_id: number;
  week_number: number;
  picked_home: boolean;
  predicted_margin: number;
  // Optional while older backends (including admin pick endpoints) omit it.
  has_pick?: boolean;
  home_abbr: string;
  away_abbr: string;
  kickoff_at: string; // ISO-8601 (UTC)
  status: "scheduled" | "in_progress" | "final";
  home_score: number | null;
  away_score: number | null;

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid WeekPicksRow (not an object)");
    if (!isNumber(data.pigeon_number)) throw new DataValidationError("pigeon_number must be number");
    if (!isString(data.pigeon_name)) throw new DataValidationError("pigeon_name must be string");
    if (!isNumber(data.game_id)) throw new DataValidationError("game_id must be number");
    if (!isNumber(data.week_number)) throw new DataValidationError("week_number must be number");
    if (!isBoolean(data.picked_home)) throw new DataValidationError("picked_home must be boolean");
    if (!isNumber(data.predicted_margin)) throw new DataValidationError("predicted_margin must be number");
    if (data.has_pick !== undefined && !isBoolean(data.has_pick)) throw new DataValidationError("has_pick must be boolean");
    if (!isString(data.home_abbr)) throw new DataValidationError("home_abbr must be string");
    if (!isString(data.away_abbr)) throw new DataValidationError("away_abbr must be string");
    if (!isString(data.kickoff_at)) throw new DataValidationError("kickoff_at must be string");

    if (!isString(data.status)) throw new DataValidationError("status must be string");
    const status = data.status as string;
    if (!["scheduled", "in_progress", "final"].includes(status)) {
      throw new DataValidationError("status must be one of scheduled|in_progress|final");
    }

    const hs = data.home_score;
    const as = data.away_score;
    if (!(hs === null || typeof hs === "number")) throw new DataValidationError("home_score must be number|null");
    if (!(as === null || typeof as === "number")) throw new DataValidationError("away_score must be number|null");

    this.pigeon_number = data.pigeon_number;
    this.pigeon_name = data.pigeon_name;
    this.game_id = data.game_id;
    this.week_number = data.week_number;
    this.picked_home = data.picked_home;
    this.predicted_margin = data.predicted_margin;
    this.has_pick = data.has_pick;
    this.home_abbr = data.home_abbr;
    this.away_abbr = data.away_abbr;
    this.kickoff_at = data.kickoff_at;
    this.status = status as WeekPicksRow["status"];
    this.home_score = hs ?? null;
    this.away_score = as ?? null;
  }
}

/**
 * One pigeon's pick-submission status for a week (admin only, no pick contents).
 * Safe to fetch before the week locks.
 */
export class PickStatusRow {
  pigeon_number: number;
  pigeon_name: string;
  submitted: boolean; // all games picked; a partial set counts as not submitted

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid PickStatusRow (not an object)");
    if (!isNumber(data.pigeon_number)) throw new DataValidationError("pigeon_number must be number");
    if (!isString(data.pigeon_name)) throw new DataValidationError("pigeon_name must be string");
    if (!isBoolean(data.submitted)) throw new DataValidationError("submitted must be boolean");

    this.pigeon_number = data.pigeon_number;
    this.pigeon_name = data.pigeon_name;
    this.submitted = data.submitted;
  }
}

/** Leaderboard row for one week (lower score is better). */
export class LeaderboardRow {
  pigeon_number: number;
  pigeon_name: string;
  week_number: number;
  score: number;
  rank: number;
  points: number;

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid LeaderboardRow (not an object)");
    if (!isNumber(data.pigeon_number)) throw new DataValidationError("pigeon_number must be number");
    if (!isString(data.pigeon_name)) throw new DataValidationError("pigeon_name must be string");
    if (!isNumber(data.week_number)) throw new DataValidationError("week_number must be number");
    if (!isNumber(data.score)) throw new DataValidationError("score must be number");
    if (!isNumber(data.rank)) throw new DataValidationError("rank must be number");
    if (!isNumber(data.points)) throw new DataValidationError("points must be number");

    this.pigeon_number = data.pigeon_number;
    this.pigeon_name = data.pigeon_name;
    this.week_number = data.week_number;
    this.score = data.score;
    this.rank = data.rank;
    this.points = data.points;
  }
}

// =============================
// Self-service player types
// =============================

/** Response from PATCH /players/{player_id}/name */
export class PlayerRename {
  player_id: number;
  pigeon_number: number;
  pigeon_name: string;

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid PlayerRename payload (not an object)");
    const { player_id, pigeon_number, pigeon_name } = data;
    if (!isNumber(player_id)) throw new DataValidationError("player_id must be number");
    if (!isNumber(pigeon_number)) throw new DataValidationError("pigeon_number must be number");
    if (!isString(pigeon_name)) throw new DataValidationError("pigeon_name must be string");
    this.player_id = player_id;
    this.pigeon_number = pigeon_number;
    this.pigeon_name = pigeon_name;
  }
}

// =============================
// Admin API types
// =============================

/** Lock info for a week as returned by /admin/weeks/locks */
export class AdminWeekLock {
  week_number: number;
  lock_at: Date;

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid AdminWeekLock payload (not an object)");
    if (!isNumber(data.week_number)) throw new DataValidationError("week_number must be number");
    this.week_number = data.week_number;
    if (data.lock_at === null || data.lock_at === undefined) {
      throw new DataValidationError("lock_at must not be null or undefined");
    } else if (isString(data.lock_at)) {
      this.lock_at = new Date(data.lock_at);
    } else if (data.lock_at instanceof Date) {
      this.lock_at = data.lock_at;
    } else {
      throw new DataValidationError("lock_at must be string or Date");
    }
  }
}

export class AdminWeekLockUpdate {
  updated_weeks: number[];
  skipped_weeks: {
    week_number: number;
    lock_at: Date | null;
    first_kickoff: Date;
    reason: "after_kickoff" | "started" | "past";
  }[];

  constructor(data: unknown) {
    // Single-week updates retain their existing no-content response.
    if (data === undefined) {
      this.updated_weeks = [];
      this.skipped_weeks = [];
      return;
    }
    if (!isRecord(data) || !Array.isArray(data.updated_weeks) || !data.updated_weeks.every(isNumber) || !Array.isArray(data.skipped_weeks)) {
      throw new DataValidationError("Invalid lock update result");
    }
    this.updated_weeks = data.updated_weeks;
    this.skipped_weeks = data.skipped_weeks.map((row: unknown) => {
      if (!isRecord(row) || !isNumber(row.week_number) || !isString(row.first_kickoff) ||
          (row.lock_at !== null && !isString(row.lock_at)) ||
          (row.reason !== "after_kickoff" && row.reason !== "started" && row.reason !== "past")) {
        throw new DataValidationError("Invalid unchanged week");
      }
      const lock = row.lock_at === null ? null : new Date(row.lock_at);
      const kickoff = new Date(row.first_kickoff);
      if ((lock && Number.isNaN(lock.getTime())) || Number.isNaN(kickoff.getTime())) {
        throw new DataValidationError("Invalid unchanged week dates");
      }
      return { week_number: row.week_number, lock_at: lock, first_kickoff: kickoff, reason: row.reason };
    });
  }
}

export type PigeonSeasonStatus = "pending" | "active" | "out";

/** A user assigned to a pigeon in the commissioner roster. */
export class AdminPigeonManager {
  user_id: number;
  email: string;
  is_primary: boolean;

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid AdminPigeonManager (not an object)");
    const { user_id, email, is_primary } = data;
    if (!isNumber(user_id)) throw new DataValidationError("manager.user_id must be number");
    if (!isString(email)) throw new DataValidationError("manager.email must be string");
    if (!isBoolean(is_primary)) throw new DataValidationError("manager.is_primary must be boolean");

    this.user_id = user_id;
    this.email = email;
    this.is_primary = is_primary;
  }
}

/** Row from GET /admin/pigeons and response from POST/PUT /admin/pigeons. */
export class AdminPigeon {
  player_id: number;
  pigeon_number: number;
  pigeon_name: string;
  /** Null when the pigeon is not claimed by an app user. */
  owner: AdminPigeonManager | null;
  managers: AdminPigeonManager[];
  season_status: PigeonSeasonStatus;
  commissioner_notes: string;

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid AdminPigeon (not an object)");
    const {
      player_id,
      pigeon_number,
      pigeon_name,
      owner,
      managers,
      season_status,
      commissioner_notes,
    } = data;

    if (!isNumber(player_id)) throw new DataValidationError("player_id must be number");
    if (!isNumber(pigeon_number)) throw new DataValidationError("pigeon_number must be number");
    if (!isString(pigeon_name)) throw new DataValidationError("pigeon_name must be string");
    if (owner !== null && owner !== undefined && !isRecord(owner)) {
      throw new DataValidationError("owner must be object|null");
    }
    if (!Array.isArray(managers)) throw new DataValidationError("managers must be array");
    if (!isString(commissioner_notes)) {
      throw new DataValidationError("commissioner_notes must be string");
    }
    const ss = season_status as string;
    if (!["pending", "active", "out"].includes(ss)) {
      throw new DataValidationError("season_status must be pending|active|out");
    }

    this.player_id = player_id;
    this.pigeon_number = pigeon_number;
    this.pigeon_name = pigeon_name;
    this.owner = owner == null ? null : new AdminPigeonManager(owner);
    this.managers = managers.map((manager) => new AdminPigeonManager(manager));
    this.season_status = ss as PigeonSeasonStatus;
    this.commissioner_notes = commissioner_notes;
  }
}

export interface PayoutRow {
  place: number;
  points: number;
}

/** Payload for POST /admin/pigeons */
export interface AdminPigeonCreateIn {
  pigeon_name: string;
  season_status: PigeonSeasonStatus;
  owner_email: string | null;
  manager_emails: string[];
  commissioner_notes: string;
}

/** Complete replacement payload for PUT /admin/pigeons/{player_id}. */
export type AdminPigeonUpdateIn = AdminPigeonCreateIn;

/**
 * Payload for PATCH /admin/weeks/{week}/lock
 * Accepts a Date or ISO string and serializes to the expected snake_case.
 */
export class AdminWeekLockUpdateIn {
  lock_at: string; // Always ISO string when serialized

  constructor(data: unknown) {
    if (!isRecord(data)) throw new DataValidationError("Invalid AdminWeekLockUpdateIn (not an object)");
    const { lock_at } = data;

    if (lock_at instanceof Date) {
      this.lock_at = lock_at.toISOString();
    } else if (isString(lock_at)) {
      // Basic sanity check: must be parseable date
      const d = new Date(lock_at);
      if (Number.isNaN(d.getTime())) throw new DataValidationError("lock_at string is not a valid date");
      this.lock_at = d.toISOString();
    } else {
      throw new DataValidationError("lock_at must be Date or ISO string");
    }
  }

  /** Ensure snake_case keys when using JSON.stringify */
  toJSON() {
    return { lock_at: this.lock_at };
  }
}

// =============================
// Admin Bulk Email types
// =============================
export interface AdminBulkEmailRequest {
  subject: string;
  text: string;
}
