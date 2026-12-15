import { useState } from "react";
import { Box, IconButton, Popover, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";

export function PigeonName({ number, name, displayNames = [] }: {
  number: number;
  name: string;
  displayNames?: string[];
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const label = `${number} ${name}`;
  if (!displayNames.length) return label;
  const title = `${displayNames.length === 1 ? "Person" : "People"} managing ${name}`;
  return (
    <>
      <Box component="button" type="button" onClick={(e) => setAnchor(e.currentTarget)}
        aria-haspopup="dialog" aria-expanded={!!anchor}
        sx={{ border: 0, p: 0, background: "none", color: "inherit", font: "inherit", cursor: "pointer",
          textDecoration: "underline dotted", textDecorationColor: "primary.main", textUnderlineOffset: "3px",
          "@media print": { textDecoration: "none" } }}>
        {label}
      </Box>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        slotProps={{ paper: { role: "dialog", "aria-label": title, sx: { p: 2, pr: 6, maxWidth: 340, "@media print": { display: "none" } } } }}>
        <IconButton size="small" onClick={() => setAnchor(null)} aria-label="Close people" sx={{ position: "absolute", top: 8, right: 8 }}>
          <CloseIcon fontSize="small" />
        </IconButton>
        {displayNames.map((displayName, index) => <Typography key={index} sx={{ py: 0.5 }}>{displayName}</Typography>)}
      </Popover>
    </>
  );
}
