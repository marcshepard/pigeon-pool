/**
 * Show picks and results
 */

import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Checkbox,
  FormControlLabel,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from "@mui/material";
import PrintIcon from "@mui/icons-material/Print";
import FileDownloadIcon from "@mui/icons-material/FileDownload";

import {
  AppSnackbar,
  InfoPopover,
  LabeledSelect,
  PickCell,
  PointsText,
  PrintOnlyStyles,
  PrintArea,
  PrintGridStyles,
  type Severity,  
} from "../components/CommonComponents";
import { type ColumnDef, DataGridLite } from "../components/DataGridLite";
import { useAuth } from "../auth/useAuth";
import { useResults } from "../hooks/useResults";
import { useSchedule } from "../hooks/useSchedule";
import { type ResultsRow } from "../utils/resultsShaping";
import { PageFit, StackColumn } from "../components/Layout";
import { PigeonName } from "../components/PigeonName";
import { usePigeonDisplayNames } from "../hooks/usePigeonDisplayNames";
import { useAppCache } from "../hooks/useAppCache";
import { shapePicksAndResults } from "../utils/picksAndResultsShaping";

export default function PicksheetPage() {
  // Auto-scroll toggle state, persisted in localStorage
  const AUTO_SCROLL_KEY = "autoScrollToPicks";
  const [autoScroll, setAutoScroll] = useState(() => {
    const v = localStorage.getItem(AUTO_SCROLL_KEY);
    return v === null ? true : v === "true";
  });

  // Persist autoScroll to localStorage
  useEffect(() => {
    localStorage.setItem(AUTO_SCROLL_KEY, String(autoScroll));
  }, [autoScroll]);

  const user = useAuth().me;
  const displayNames = usePigeonDisplayNames();
  const { lockedWeeks, loading: scheduleLoading } = useSchedule();
  const [week, setWeek] = useState<number | null>(null);
  const [snack, setSnack] = useState({ open: false, message: "", severity: "info" as Severity });

  // choose default week when lockedWeeks loaded
  useEffect(() => {
    if (week == null && lockedWeeks.length) {
      setWeek(lockedWeeks[lockedWeeks.length - 1]);
    }
  }, [lockedWeeks, week]);

  // True once we know for certain no week has locked yet this season
  const noDataYet = !scheduleLoading && lockedWeeks.length === 0;

  const { rows: legacyRows, games, currentWeek, consensusRow, loading, error } = useResults(week);
  const resultsData = useAppCache(s => week === null ? undefined : s.resultsByWeek[week]?.data);
  const rows = useMemo(
    () => resultsData ? shapePicksAndResults(resultsData.picks, resultsData.lb).rows : legacyRows,
    [resultsData, legacyRows],
  );

  // Popover for auto-update info
  const [autoUpdateAnchor, setAutoUpdateAnchor] = useState<null | HTMLElement>(null);

  useEffect(() => {
    if (error) setSnack({ open: true, message: error, severity: "error" });
  }, [error]);

  // Auto-scroll to user row when rows or week change
  useEffect(() => {
    if (!autoScroll) return;
    if (!rows.length) return;
    const el = document.querySelector('.user-row');
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [rows, week, autoScroll]);

  // Determine whether to show result columns based on selected vs current week
  const showResultsCols = useMemo(() => {
    if (week == null) return false;
    const isCurrentSelected = currentWeek != null && week === currentWeek.week;
    // Show for earlier weeks always; for current week, only when not scheduled
    return !isCurrentSelected || (currentWeek?.status !== "scheduled");
  }, [week, currentWeek]);

  // Whether the selected week's games have started (any non-scheduled game)
  const selectedWeekHasStarted = useMemo(() => {
    return games.some(g => g.status !== "scheduled");
  }, [games]);

  // Memoize defaultSort to prevent unnecessary re-renders and sort resets
  const defaultSort = useMemo(() => {
    return showResultsCols 
      ? { key: "points", dir: "asc" as const } 
      : { key: "pigeon_name", dir: "asc" as const };
  }, [showResultsCols]);

  // Columns ----------------------------------------------------------
  const columns: ColumnDef<ResultsRow>[] = useMemo(() => {
    // Precompute tie counts for rank column
    const rankCounts = new Map<number, number>();
    for (const r of rows) {
      if (r.rank !== null) {
        rankCounts.set(r.rank, (rankCounts.get(r.rank) ?? 0) + 1);
      }
    }

    const cols: ColumnDef<ResultsRow>[] = [
      {
        key: "pigeon_name",
        header: "Pigeon",
        pin: "left",
        valueGetter: (r) => r.pigeon_number,
        renderCell: (r) => <PigeonName number={r.pigeon_number} name={r.pigeon_name} displayNames={displayNames[r.pigeon_number]} />,
      },
    ];

    if (showResultsCols) {
      cols.push({
        key: "points",
        header: "Score",
        align: "left",
        // If user has no picks at all (points null), sort as 800 so they're bottom on asc
        // Display remains "—" for null
        valueGetter: (r) => (r.points == null ? 800 : r.points),
        renderCell: (r) => (r.points ?? "—"),
      });
      cols.push({
        key: "rank",
        header: "Rank",
        align: "left",
        valueGetter: (r) => (r.rank ?? Number.POSITIVE_INFINITY),
        renderCell: (r) => {
          if (r.rank === null) return "—";
          const tie = (rankCounts.get(r.rank) ?? 0) > 1;
          return `${tie ? "T" : ""}${r.rank}`;
        },
      });
    }

    // Sort games: scheduled/in_progress first, final last; kickoff order within each group
    const sortedGames = [...games].sort((a, b) => {
      const statusOrder = (s: string) => s === "final" ? 1 : 0;
      const statusDiff = statusOrder(a.status ?? "scheduled") - statusOrder(b.status ?? "scheduled");
      if (statusDiff !== 0) return statusDiff;
      const at = new Date(a.kickoff_at).getTime();
      const bt = new Date(b.kickoff_at).getTime();
      return at - bt;
    });

    for (const g of sortedGames) {
      const key = `g_${g.game_id}`;
      // Build a sub-label under the matchup: Not started | Live: TEAM M | Final score
      // Only show when the selected week has started
      let subLabel: string = "";
      if (selectedWeekHasStarted) {
        if (g.status === "scheduled") {
          subLabel = "Not started";
        } else if (g.status === "in_progress") {
          // Show running margin like finals but with Live: prefix
          if (g.home_score != null && g.away_score != null) {
            const signed = g.home_score - g.away_score; // +home, -away, 0 tie
            subLabel = signed === 0
              ? "Live: TIE"
              : `Live: ${signed >= 0 ? g.home_abbr : g.away_abbr} ${Math.abs(signed)}`;
          } else {
            subLabel = "Live";
          }
        } else if (g.status === "final" && g.home_score != null && g.away_score != null) {
          const signed = g.home_score - g.away_score; // +home, -away, 0 tie
          subLabel = signed === 0 ? "TIE" : `${signed >= 0 ? g.home_abbr : g.away_abbr} ${Math.abs(signed)}`;
        }
      }

      cols.push({
        key,
        header: (
          <Box sx={{ textAlign: "left", lineHeight: 1.15 }}>
            <Box>{g.away_abbr} @ {g.home_abbr}</Box>
            {subLabel && (
              <PointsText sx={{ display: "block" }}>{subLabel}</PointsText>
            )}
          </Box>
        ),
        align: "left",
        sortable: true,
        nullsLastAlways: true,
        // For sorting: treat no pick or placeholder 0 as missing (null)
        valueGetter: (r) => {
          const v = r.picks[key]?.signed;
          return (v == null || v === 0) ? null : v;
        },
        renderCell: (r) => {
          const cell = r.picks[key];
          return cell ? <PickCell label={cell.label} signed={cell.signed} /> : "—";
        },
      });
    }

    return cols;
  }, [games, rows, selectedWeekHasStarted, showResultsCols, displayNames]);

  if (!user) return null; // Can't happen due to route protection

  // Export to CSV
  const handleExport = () => {
    if (!week) return;

    // Build CSV content
    const csvRows: string[] = [];
    
    // Header row
    const headers = ['Pigeon'];
    if (showResultsCols) {
      headers.push('Score', 'Rank');
    }
    games.forEach(g => {
      headers.push(`${g.away_abbr} @ ${g.home_abbr}`);
    });
    csvRows.push(headers.map(h => `"${h}"`).join(','));

    // Data rows
    rows.forEach(row => {
      const cells: string[] = [];
      cells.push(`"${row.pigeon_number} ${row.pigeon_name}"`);
      if (showResultsCols) {
        cells.push(row.points?.toString() ?? '');
        cells.push(row.rank?.toString() ?? '');
      }
      games.forEach(g => {
        const key = `g_${g.game_id}`;
        const pick = row.picks[key];
        cells.push(pick ? `"${pick.label}"` : '');
      });
      csvRows.push(cells.join(','));
    });

    // Add consensus row if present
    if (consensusRow) {
      const cells: string[] = [];
      cells.push(`"${consensusRow.pigeon_number} ${consensusRow.pigeon_name}"`);
      if (showResultsCols) {
        cells.push('', ''); // No score/rank for consensus
      }
      games.forEach(g => {
        const key = `g_${g.game_id}`;
        const pick = consensusRow.picks[key];
        cells.push(pick ? `"${pick.label}"` : '');
      });
      csvRows.push(cells.join(','));
    }

    // Create and download CSV
    const csvContent = csvRows.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Week_${week}_Picks.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

    return (
      <PageFit
        header={
          <Box sx={{ py: 1 }}>
            <PrintOnlyStyles areaClass="print-area" landscape margin="8mm" />
            <PrintGridStyles />
            
            <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
              {/* Week picker */}
              <LabeledSelect
                label="Week"
                value={lockedWeeks.length === 0 || week == null ? "" : String(week)}
                onChange={(e) => setWeek(Number(e.target.value))}
                options={lockedWeeks.map((w) => ({
                  value: String(w),
                  label: `Week ${w}`,
                }))}
                sx={{ minWidth: 90 }}
              />

              {/* Title */}
              <Box sx={{ flex: 1, textAlign: 'center' }}>
                <Typography
                  variant="h6"
                  fontWeight="bold"
                  style={{ margin: 0 }}
                >
                  {noDataYet
                    ? "No data"
                    : week == null
                      ? "Loading results…"
                      : week == currentWeek?.week ?
                        (currentWeek?.status === "final"
                          ? "Final results"
                          : currentWeek?.status === "scheduled"
                            ? "Picks"
                            : "Partial results")
                          : "Final results"
                  }
                </Typography>
                {noDataYet && (
                  <Typography variant="body2" color="text.secondary">
                    Come back after the Week 1 submission deadline to see everyone's picks.
                  </Typography>
                )}
              </Box>

              {/* Export & Print */}
              <Box display="flex" justifyContent="flex-end" alignItems="center" gap={1}>
                  <Tooltip title="Export">
                    <IconButton color="primary" onClick={handleExport}>
                      <FileDownloadIcon />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Print">
                    <IconButton color="primary" onClick={() => window.print()}>
                      <PrintIcon />
                    </IconButton>
                  </Tooltip>
              </Box>
            </Stack>

            {loading ? (
              <Alert severity="info">Loading…</Alert>
            ) : noDataYet ? null : (
              <>
                {showResultsCols && games.some(g => g.status === "in_progress") && (
                  <>
                    <Box sx={{ mt: 1, display: 'flex', alignItems: 'center' }}>
                      <Typography variant="body1" sx={{ mr: 0.5 }}>
                        Results include{' '}
                        <Box
                          component="span"
                          sx={{ color: 'primary.main', textDecoration: 'underline', cursor: 'pointer', fontWeight: 500 }}
                          onClick={e => setAutoUpdateAnchor(e.currentTarget as HTMLElement)}
                          tabIndex={0}
                          role="button"
                          aria-label="About auto-updated scores"
                        >
                          in-progress games
                        </Box>
                      </Typography>
                    </Box>
                    <InfoPopover
                      anchorEl={autoUpdateAnchor}
                      onClose={() => setAutoUpdateAnchor(null)}
                    >
                      Scores and rank are auto-updated every {import.meta.env.VITE_AUTO_REFRESH_INTERVAL_MINUTES || 30} minutes and include in-progess games
                    </InfoPopover>
                  </>
                )}
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={autoScroll}
                      onChange={e => setAutoScroll(e.target.checked)}
                      size="small"
                    />
                  }
                  label={<Typography variant="body2">Auto-scroll to my picks</Typography>}
                />
              </>
            )}
          </Box>
        }
      >
        {!loading && !noDataYet && (
          <StackColumn>
            <PrintArea className="print-grid-area" sx={{ flex: 1, minHeight: 0 }}>
              <DataGridLite<ResultsRow>
                key={`grid-${week}`}
                rows={rows}
                columns={columns}
                pinnedTopRows={[]}
                pinnedBottomRows={consensusRow ? [consensusRow] : []}
                defaultSort={defaultSort}
                printTitle={`Results — Week ${week ?? ""}`}
                getRowId={(r) => r.pigeon_number}
                highlightRowId={user.pigeon_number}
                highlightExtraRowIds={user.alternates.map(a => a.pigeon_number)}
                autoScrollHighlightOnSort={autoScroll}
              />
            </PrintArea>
          </StackColumn>
        )}

        <AppSnackbar
          open={snack.open}
          message={snack.message}
          severity={snack.severity}
          onClose={() => setSnack((s) => ({ ...s, open: false }))}
        />
      </PageFit>
    );
}
