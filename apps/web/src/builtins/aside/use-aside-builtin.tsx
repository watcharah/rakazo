import { useLingui } from "@lingui/react/macro";
import type { Bot, Group, Me, PageDetail } from "@rakazo/contracts";
import type { DesktopBrowserOpen } from "@rakazo/contracts/builtins/aside";
import { Button } from "@rakazo/ui-web";
import { Minimize2, PanelRight, Pencil } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import { desktopBridge } from "../../lib/platform/desktop";
import type { SidePanelExtension } from "../../pages/shell/resizable-side-panel";
import type { RightPanel } from "../../pages/shell/use-right-panel";
import { useAsidePages } from "./use-aside-pages";

const AsidePanel = lazy(() => import("./aside-panel"));

/** The built-in's only connection to the shared chat shell. */
export function useAsideBuiltin(
  { panel, setPanel }: Pick<RightPanel, "panel" | "setPanel">,
  owner: Pick<Me, "userId" | "spaceId"> | null | undefined,
  bot: Pick<Bot, "id"> | undefined,
  group: Pick<Group, "id"> | undefined,
  covered: boolean,
) {
  const { t } = useLingui();
  const bridge = desktopBridge()?.aside;
  const pages = useAsidePages(setPanel);
  const active = panel === "aside";
  const [opened, setOpened] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [browserRequest, setBrowserRequest] = useState<DesktopBrowserOpen | null>(null);
  const browserConsumed = useCallback(() => setBrowserRequest(null), []);
  useEffect(
    () =>
      bridge?.onEvent((event) => {
        if (
          event.type !== "open-browser" ||
          event.spaceId !== owner?.spaceId ||
          event.botId !== bot?.id
        )
          return;
        setExpanded(false);
        setBrowserRequest(event);
        setPanel("aside");
      }),
    [bridge, owner?.spaceId, bot?.id, setPanel],
  );
  const openPage = useCallback(
    (pageId: string) => {
      setExpanded(false);
      pages.open({ pageId, title: t`Page`, mode: "read" });
    },
    [pages.open, t],
  );
  useEffect(() => {
    if (active) setOpened(true);
  }, [active]);
  const key = owner ? `${owner.userId}:${owner.spaceId}` : null;
  const extension: SidePanelExtension | undefined = key
    ? {
        active,
        expanded,
        content:
          active || opened ? (
            <Suspense fallback={null}>
              <AsidePanel
                key={key}
                bridge={bridge}
                visible={active && !covered}
                botId={bot?.id}
                groupId={group?.id}
                storageKey={key}
                pages={pages}
                browserRequest={browserRequest}
                onBrowserConsumed={browserConsumed}
                spaceId={owner?.spaceId}
                expanded={expanded}
                onExpand={() => setExpanded((value) => !value)}
                onClose={() => setPanel(null)}
              />
            </Suspense>
          ) : null,
      }
    : undefined;
  return {
    openPage: key ? openPage : undefined,
    panel: extension,
    action: (
      <IconTooltip label={t`Open side panel`}>
        <Button
          variant="floating"
          size="icon-lg"
          aria-label={t`Open side panel`}
          aria-expanded={active}
          onClick={() => setPanel(active ? null : "aside")}
          className="app-no-drag"
        >
          <PanelRight className="size-4.5" strokeWidth={1.75} />
        </Button>
      </IconTooltip>
    ),
    pageActions: (page: PageDetail, close: () => void) => (
      <>
        <IconTooltip label={t`Open in side panel`}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t`Open in side panel`}
            onClick={() => {
              setExpanded(false);
              pages.open({ pageId: page.id, title: page.title, mode: "read" });
              close();
            }}
          >
            <Minimize2 className="size-4" />
          </Button>
        </IconTooltip>
        <IconTooltip label={t`Edit page`}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t`Edit page`}
            onClick={() => {
              setExpanded(false);
              pages.open({ pageId: page.id, title: page.title, mode: "edit" });
              close();
            }}
          >
            <Pencil className="size-4" />
          </Button>
        </IconTooltip>
      </>
    ),
  };
}
