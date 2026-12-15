/**
 * Year-to-date (client-computed from /results/leaderboard)
 */

import { useEffect, useMemo, useState } from "react";
import { Box, Stack, Typography, Alert, IconButton, Tooltip } from "@mui/material";
import PrintIcon from "@mui/icons-material/Print";
import {
  AppSnackbar,
  PrintArea,
  type Severity
} from "../components/CommonComponents";
import { type ColumnDef, DataGridLite } from "../components/DataGridLite";
import { PageFit, StackColumn } from "../components/Layout";

import { useAuth } from "../auth/useAuth";
import { useYtd } from "../hooks/useYtd";
import type { YtdRow } from "../hooks/useYtd";
import { PigeonName } from "../components/PigeonName";
import { usePigeonDisplayNames } from "../hooks/usePigeonDisplayNames";


export default function YtdPage() {
  const { state } = useAuth();
  const displayNames = usePigeonDisplayNames();
  const { rows, weeks, paidCount, loading, error } = useYtd();
  const [snack, setSnack] = useState({ open: false, message: "", severity: "info" as Severity });

  // surface hook errors in the snackbar if you like
  useEffect(() => {
    if (error) setSnack({ open: true, message: error, severity: "error" });
  }, [error]);

  const columns: ColumnDef<YtdRow>[] = useMemo(() => {
    // Precompute tie counts for YEAR (yearRankPts) and RANK (yearRankRet)
    const ptsCounts = new Map<number, number>();
    const retCounts = new Map<number, number>();
    for (const r of rows) {
      ptsCounts.set(r.yearRankPts, (ptsCounts.get(r.yearRankPts) ?? 0) + 1);
      retCounts.set(r.yearRankRet, (retCounts.get(r.yearRankRet) ?? 0) + 1);
    }
    const cols: ColumnDef<YtdRow>[] = [
      {
        key: "pigeon",
        header: "Pigeon",
        pin: "left",
        valueGetter: (r) => r.pigeon_number,
        renderCell: (r) => <PigeonName number={r.pigeon_number} name={r.pigeon_name} displayNames={displayNames[r.pigeon_number]} />,
      },
    ];

    for (const w of weeks) {
      cols.push({
        key: `w_${w}`,
        header: `W${w}`,
        align: "left",
        valueGetter: (r) => r.byWeek[w]?.points ?? null,
        renderCell: (r) => {
          const points = r.byWeek[w]?.points;
          if (typeof points === "number") {
            const allPoints = weeks
              .map(ww => r.byWeek[ww]?.points)
              .filter((p): p is number => typeof p === "number");
            const maxPoints = allPoints.length >= 2 ? Math.max(...allPoints) : null;
            
            // Only mark the first occurrence of the max with asterisk
            let isExcluded = false;
            if (maxPoints !== null && points === maxPoints) {
              // Check if this is the first week with max points
              const firstMaxWeek = weeks.find(ww => r.byWeek[ww]?.points === maxPoints);
              isExcluded = w === firstMaxWeek;
            }
            
            // Format: whole numbers without decimal, else one decimal
            const formatted = Number.isInteger(points) ? String(points) : points.toFixed(1);
            const text = `${formatted}${isExcluded ? "*" : ""}`;
            
            // Bold if points < 6
            return points < 6 ? <strong><i>{text}</i></strong> : text;
          }
          return "—";
        },
        info: `Points for week ${w} (* = excluded from POINTS)`,
      });
    }

    cols.push(
      { key: "pointsAdj",  header: "POINTS", align: "left",
        valueGetter: (r) => r.pointsAdj, renderCell: (r) => Number.isInteger(r.pointsAdj) ? String(r.pointsAdj) : r.pointsAdj.toFixed(1),
        info: "Total weekly position points, excluding the worst week (*)" },
      { key: "yearRankPts", header: "YEAR",   align: "left",
        valueGetter: (r) => r.yearRankPts, renderCell: (r) => {
          const val = r.yearRankPts;
          const tie = (ptsCounts.get(val) ?? 0) > 1;
          const star = val >= 1 && val <= paidCount ? "*" : "";
          return `${tie ? "T" : ""}${val}${star}`;
        },
        info: `Ranking for year based on total points (T=Tie, *=Top ${paidCount})` },
      { key: "top5",        header: "TOP",    align: "left",
        valueGetter: (r) => r.top5, renderCell: (r) => String(r.top5),
        info: `Number of weekly finishes in the top ${paidCount}` },
      { key: "returnTotal", header: "RETURN", align: "left",
        valueGetter: (r) => r.returnTotal, renderCell: (r) => Number.isInteger(r.returnTotal) ? String(r.returnTotal) : r.returnTotal.toFixed(2),
        info: "Total return, year-to-date" },
      { key: "yearRankRet", header: "RANK",   align: "left",
        valueGetter: (r) => r.yearRankRet, renderCell: (r) => {
          const val = r.yearRankRet;
          const tie = (retCounts.get(val) ?? 0) > 1;
          return `${tie ? "T" : ""}${val}`;
        },
        info: "Ranking for year based on total return (T=Tie)" },
    );

    return cols;
  }, [weeks, rows, paidCount, displayNames]);

  return (
    <PageFit
      header={
        <Box>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
            <Typography variant="h6" fontWeight="bold" sx={{ flex: 1, textAlign: "left" }}>
              Year-to-date
            </Typography>
            <Box sx={{ flex: 1 }} />
            <Box sx={{ flex: 1, textAlign: "right" }}>
              <Tooltip title="Print">
                <IconButton color="primary" onClick={() => window.print()}>
                  <PrintIcon />
                </IconButton>
              </Tooltip>
            </Box>
          </Stack>

          {loading && <Alert severity="info">Loading…</Alert>}
        </Box>
      }
    >
      {!loading && (
        <StackColumn>
          <PrintArea className="print-grid-area" sx={{ flex: 1, minHeight: 0 }}>
            <DataGridLite<YtdRow>
              rows={rows}
              columns={columns}
              defaultSort={{ key: "pigeon", dir: "asc" }}
              emptyMessage="Come back after Week 1 is over to see the year-to-date results."
              printTitle="Pigeon Pool — Year to Date"
              getRowId={(r) => r.pigeon_number}
              highlightRowId={state.status === "signedIn" ? state.user.pigeon_number : undefined}
              highlightExtraRowIds={state.status === "signedIn" ? state.user.alternates.map(a => a.pigeon_number) : undefined}
            />
          </PrintArea>
        </StackColumn>
      )}

      <AppSnackbar
        open={snack.open}
        message={snack.message}
        severity={snack.severity}
        onClose={() => setSnack(s => ({ ...s, open: false }))}
      />
    </PageFit>
  );
}
