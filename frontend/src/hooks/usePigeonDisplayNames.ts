import { useEffect, useState } from "react";
import { getPigeonDisplayNames } from "../backend/fetch";
import { useAuth } from "../auth/useAuth";

/** Separate from results so names never enter pick exports or scoring data. */
export function usePigeonDisplayNames() {
  const { me } = useAuth();
  const tenantId = me?.tenant_id;
  const email = me?.email;
  const ownName = me?.display_name;
  const [names, setNames] = useState<Record<number, string[]>>({});
  useEffect(() => {
    let cancelled = false;
    setNames({});
    if (tenantId) {
      getPigeonDisplayNames().then((rows) => {
        if (!cancelled) setNames(Object.fromEntries(rows.map((r) => [r.pigeon_number, r.display_names])));
      }).catch(() => { /* Optional enhancement: table remains usable without names. */ });
    }
    return () => { cancelled = true; };
  }, [tenantId, email, ownName]);
  return names;
}
