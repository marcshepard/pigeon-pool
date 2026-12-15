import { useState } from "react";
import { Alert, AlertTitle, Box, Button, IconButton, Stack, Tooltip } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { useAuth } from "../auth/useAuth";
import { dismissDisplayNamePrompt } from "../backend/fetch";
import { DisplayNameDialog } from "./DisplayNameDialog";

/** Home-only invitation; dismissals are stored on the membership, never the device. */
export function DisplayNamePrompt() {
  const { me, refresh } = useAuth();
  const [open, setOpen] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const showPrompt = me?.activeTenant?.display_name_prompt_enabled &&
    !me.display_name?.trim() && !me.display_name_prompt_dismissed;

  const dismiss = async () => {
    setDismissing(true);
    setError(null);
    try {
      await dismissDisplayNamePrompt();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDismissing(false);
    }
  };

  return (
    <>
      {showPrompt && (
        <Box sx={{ mt: 2 }}>
          <Alert severity="info" action={
            <Tooltip title="Don’t ask again in this pool">
              <span><IconButton size="small" aria-label="Don’t ask again in this pool" onClick={dismiss} disabled={dismissing}><CloseIcon fontSize="small" /></IconButton></span>
            </Tooltip>
          }>
            <AlertTitle>Help your pool recognize you</AlertTitle>
            Add an optional display name so members know which pigeons you manage.
            <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
              <Button size="small" onClick={() => setOpen(true)} disabled={dismissing}>Add display name</Button>
              <Button size="small" color="inherit" onClick={dismiss} disabled={dismissing}>Don’t ask again</Button>
            </Stack>
          </Alert>
          {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
        </Box>
      )}
      {open && <DisplayNameDialog onClose={() => setOpen(false)} />}
    </>
  );
}
