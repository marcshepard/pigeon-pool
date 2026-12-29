import type { LeaderboardRow, WeekPicksRow } from "../backend/types";
import { shapeRowsAndGames } from "./resultsShaping";

/** Page-only projection: never replace the legacy rows cached for Analytics. */
export function shapePicksAndResults(picks: WeekPicksRow[], leaderboard: LeaderboardRow[]) {
  const shaped = shapeRowsAndGames(picks, leaderboard);
  const rows = new Map(shaped.rows.map(row => [row.pigeon_number, row]));
  const submitted = new Set<number>();

  for (const pick of picks) {
    // Older API responses retain the previous zero-as-blank behavior.
    const hasPick = pick.has_pick ?? pick.predicted_margin !== 0;
    if (!hasPick) continue;
    submitted.add(pick.pigeon_number);
    if (pick.predicted_margin !== 0) continue;

    const cell = rows.get(pick.pigeon_number)!.picks[`g_${pick.game_id}`];
    cell.label = "TIE";
    if ((pick.status === "final" || pick.status === "in_progress") &&
        pick.home_score !== null && pick.away_score !== null) {
      // Match v_results: a predicted tie incurs +7, including an actual tie.
      cell.score = Math.abs(pick.home_score - pick.away_score) + 7;
      cell.label += ` (${cell.score})`;
    }
  }

  const leaderboardByPigeon = new Map(leaderboard.map(row => [row.pigeon_number, row]));
  for (const row of shaped.rows) {
    const standing = leaderboardByPigeon.get(row.pigeon_number);
    // Unsubmitted weeks keep their blank score; individual missing cells stay blank.
    row.points = submitted.has(row.pigeon_number) ? standing?.score ?? null : null;
    row.rank = standing?.rank ?? null;
  }
  return shaped;
}
