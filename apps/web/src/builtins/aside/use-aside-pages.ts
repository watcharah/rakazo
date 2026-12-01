import { useCallback, useState } from "react";
import type { Panel } from "../../pages/shell/right-panel-state";

export type AsidePageMode = "read" | "edit";
export type AsidePageRequest = { pageId: string; title: string; mode: AsidePageMode };

export function useAsidePages(setPanel: (panel: Panel) => void) {
  const [request, setRequest] = useState<AsidePageRequest | null>(null);
  const open = useCallback(
    (page: AsidePageRequest) => {
      setRequest(page);
      setPanel("aside");
    },
    [setPanel],
  );
  const consumed = useCallback(() => setRequest(null), []);
  return { request, open, consumed };
}

export type AsidePages = ReturnType<typeof useAsidePages>;
