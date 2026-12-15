import { useState } from "react";
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, TextField, Typography } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import { useAuth } from "../auth/useAuth";
import { setDisplayName } from "../backend/fetch";

/** Mount when opened so each visit starts with the currently saved name. */
export function DisplayNameDialog({ onClose }: { onClose: () => void }) {
  const { me, refresh } = useAuth();
  const [name, setName] = useState(me?.display_name ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await setDisplayName(name.trim());
      await refresh();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={saving ? undefined : onClose} maxWidth="xs" fullWidth aria-labelledby="display-name-title">
      <DialogTitle id="display-name-title" sx={{ pr: 6 }}>
        Display name
      </DialogTitle>
      <IconButton aria-label="Close display name settings" disabled={saving} onClick={onClose} sx={{ position: "absolute", right: 12, top: 12 }}>
        <CloseIcon />
      </IconButton>
      <DialogContent>
        <Stack spacing={3} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            Help pool members recognize you beside pigeons you manage.
          </Typography>
          <TextField
            autoFocus fullWidth label="Display name (optional)" value={name} disabled={saving}
            onChange={(e) => setName(e.target.value)}
            inputProps={{ maxLength: 40 }}
            helperText="Leave blank to stay unnamed."
          />
          {me && me.available_tenants.length > 1 && (
            <Typography variant="body2" color="text.secondary">
              Applies only to {me.activeTenant?.name}.
            </Typography>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button variant="contained" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
      </DialogActions>
    </Dialog>
  );
}
