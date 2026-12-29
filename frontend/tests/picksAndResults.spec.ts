import { expect, test } from "@playwright/test";
import { LeaderboardRow, WeekPicksRow } from "../src/backend/types";
import { shapePicksAndResults } from "../src/utils/picksAndResultsShaping";
import { shapeRowsAndGames } from "../src/utils/resultsShaping";
import { readFileSync } from "node:fs";

function pick(overrides: Partial<WeekPicksRow> = {}) {
  return new WeekPicksRow({
    pigeon_number: 48, pigeon_name: "HWH", game_id: 507, week_number: 16,
    picked_home: true, predicted_margin: 0, has_pick: true,
    home_abbr: "NYJ", away_abbr: "NE", kickoff_at: "2026-12-27T18:00:00Z",
    status: "final", home_score: 34, away_score: 0, ...overrides,
  });
}

function standing(overrides: Partial<LeaderboardRow> = {}) {
  return new LeaderboardRow({
    pigeon_number: 48, pigeon_name: "HWH", week_number: 16,
    score: 172, rank: 32, points: 32, ...overrides,
  });
}

for (const pickedHome of [true, false]) {
  for (const [homeScore, awayScore, score] of [[34, 0, 41], [0, 34, 41], [0, 0, 7]]) {
    test(`explicit tie scores ${score} for ${homeScore}-${awayScore}, picked_home=${pickedHome}`, () => {
      const { rows } = shapePicksAndResults(
        [pick({ picked_home: pickedHome, home_score: homeScore, away_score: awayScore })],
        [standing()],
      );
      expect(rows[0].picks.g_507.label).toBe(`TIE (${score})`);
      expect(rows[0].picks.g_507.score).toBe(score);
      expect(rows[0].points).toBe(172);
      expect(rows[0].rank).toBe(32);
    });
  }
}

test("a wholly unsubmitted week stays blank, including its total", () => {
  const missing = pick({ pigeon_number: 16, pigeon_name: "ehowells", has_pick: false });
  const { rows } = shapePicksAndResults([missing], [standing({ pigeon_number: 16, score: 800 })]);
  expect(rows[0].picks.g_507.label).toBe("");
  expect(rows[0].picks.g_507.score).toBeUndefined();
  expect(rows[0].points).toBeNull();
});

test("partial weeks keep missing cells blank and use the database penalty in their total", () => {
  const { rows } = shapePicksAndResults([
    pick({ predicted_margin: 3 }),
    pick({ game_id: 508, has_pick: false }),
  ], [standing({ score: 165 })]);
  expect(rows[0].picks.g_507.label).toBe("NYJ 3 (31)");
  expect(rows[0].picks.g_508.label).toBe("");
  expect(rows[0].points).toBe(165);
});

test("live and scheduled tie labels; no standing before scoring starts", () => {
  const live = shapePicksAndResults([pick({ status: "in_progress" })], [standing({ score: 41 })]);
  expect(live.rows[0].picks.g_507.label).toBe("TIE (41)");
  expect(live.rows[0].points).toBe(41);
  const scheduled = shapePicksAndResults([
    pick({ status: "scheduled", home_score: null, away_score: null }),
  ], []);
  expect(scheduled.rows[0].picks.g_507.label).toBe("TIE");
  expect(scheduled.rows[0].points).toBeNull();
  expect(scheduled.rows[0].rank).toBeNull();
});

test("database display cap and rank are used without recomputing ranks", () => {
  const { rows } = shapePicksAndResults([pick({ predicted_margin: 1000 })], [standing({ score: 800, rank: 40 })]);
  expect(rows[0].points).toBe(800);
  expect(rows[0].rank).toBe(40);
});

test("older API payloads still parse and do not turn missing zeros into ties", () => {
  const old = pick({ has_pick: undefined });
  const { rows } = shapePicksAndResults([old], [standing()]);
  expect(rows[0].picks.g_507.label).toBe("");
  expect(rows[0].points).toBeNull();
});

test("page projection does not mutate raw responses or the legacy Analytics rows", () => {
  const picks = [pick(), pick({ pigeon_number: 16, has_pick: false })];
  const leaderboard = [standing(), standing({ pigeon_number: 16, score: 800 })];
  const original = JSON.stringify({ picks, leaderboard });
  const legacy = shapeRowsAndGames(picks, leaderboard);
  const legacyBefore = JSON.stringify(legacy);
  shapePicksAndResults(picks, leaderboard);
  expect(JSON.stringify({ picks, leaderboard })).toBe(original);
  expect(JSON.stringify(legacy)).toBe(legacyBefore);
  expect(shapeRowsAndGames(picks, leaderboard)).toEqual(legacy);
});

test("frozen historical weeks retain their previous Results and shared Analytics rows", () => {
  test.skip(!process.env.PP_RESULTS_SNAPSHOT, "Set PP_RESULTS_SNAPSHOT to a frozen picks/leaderboard JSON export");
  const data = JSON.parse(readFileSync(process.env.PP_RESULTS_SNAPSHOT!, "utf8")) as {
    picks: unknown[]; leaderboard: unknown[];
  };
  const picks = data.picks.map(row => new WeekPicksRow(row));
  const leaderboard = data.leaderboard.map(row => new LeaderboardRow(row));
  const weeks = [...new Set(picks.map(row => row.week_number))];
  let unchangedWeeks = 0;
  let changedRows = 0;
  for (const week of weeks) {
    const weekPicks = picks.filter(row => row.week_number === week);
    const weekLeaderboard = leaderboard.filter(row => row.week_number === week);
    const oldPicks = weekPicks.map(row => {
      const old = { ...row };
      delete old.has_pick;
      return new WeekPicksRow(old);
    });
    const oldRows = shapeRowsAndGames(oldPicks, weekLeaderboard);
    const corrected = shapePicksAndResults(weekPicks, weekLeaderboard);
    // Adding the API flag and projecting the Results page cannot alter shared rows.
    expect(shapeRowsAndGames(weekPicks, weekLeaderboard)).toEqual(oldRows);
    if (!weekPicks.some(row => row.has_pick && row.predicted_margin === 0)) {
      expect(corrected, `Week ${week}`).toEqual(oldRows);
      unchangedWeeks++;
    } else {
      for (let i = 0; i < corrected.rows.length; i++) {
        if (JSON.stringify(corrected.rows[i]) !== JSON.stringify(oldRows.rows[i])) changedRows++;
      }
      const hwh = corrected.rows.find(row => row.pigeon_number === 48);
      expect(hwh?.picks.g_507.label).toBe("TIE (41)");
      expect(hwh?.points).toBe(172);
      expect(hwh?.rank).toBe(32);
      expect(corrected.rows.find(row => row.pigeon_number === 16)?.points).toBeNull();
    }
  }
  console.log(`Historical comparison: ${weeks.length} weeks, ${picks.length} pick cells, ${unchangedWeeks} identical weeks, ${changedRows} corrected rows in tie weeks; shared rows identical in every week.`);
});
