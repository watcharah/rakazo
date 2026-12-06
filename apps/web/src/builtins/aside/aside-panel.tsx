import { Trans, useLingui } from "@lingui/react/macro";
import type { PageDetail } from "@rakazo/contracts";
import type {
  DesktopAside,
  DesktopBrowserOpen,
  DesktopBrowserScope,
} from "@rakazo/contracts/builtins/aside";
import { bestEffort } from "@rakazo/logging/best-effort";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@rakazo/ui-web";
import {
  FileText,
  Globe,
  Maximize2,
  Minimize2,
  PanelRightClose,
  Plus,
  SquareTerminal,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { IconTooltip } from "../../components/IconTooltip";
import { usePageSession } from "../../lib/pages/pages";
import type { AsidePageMode, AsidePages } from "./use-aside-pages";

const BrowserPane = lazy(() => import("./browser-pane"));
const TerminalPane = lazy(() => import("./terminal-pane"));
const PageEditor = lazy(() => import("./page-editor"));
const PageReader = lazy(() => import("./page-reader"));

type Tab = { id: string; title: string } & (
  | { kind: "browser"; scope?: DesktopBrowserScope; native?: boolean; url?: string }
  | { kind: "terminal" }
  | { kind: "page"; pageId?: string; botId?: string; groupId?: string; mode?: AsidePageMode }
);

function restoredTabs(key: string): Tab[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value
      .filter(
        (tab): tab is Tab =>
          tab &&
          typeof tab === "object" &&
          tab.kind === "page" &&
          typeof tab.id === "string" &&
          typeof tab.pageId === "string" &&
          typeof tab.title === "string",
      )
      .slice(0, 16);
  } catch {
    return [];
  }
}

export default function AsidePanel({
  bridge,
  visible,
  botId,
  groupId,
  storageKey,
  expanded,
  onExpand,
  onClose,
  pages,
  browserRequest,
  onBrowserConsumed,
  spaceId,
}: {
  bridge?: DesktopAside;
  visible: boolean;
  botId?: string;
  groupId?: string;
  storageKey: string;
  expanded: boolean;
  onExpand: () => void;
  onClose: () => void;
  pages: AsidePages;
  browserRequest?: DesktopBrowserOpen | null;
  onBrowserConsumed?: () => void;
  spaceId?: string;
}) {
  const { t } = useLingui();
  const session = usePageSession();
  const key = `rakazo:desktop-pages:${storageKey}`;
  const [tabs, setTabs] = useState(() => restoredTabs(key));
  const [selected, setSelected] = useState<string | null>(() => tabs[0]?.id ?? null);
  const [closing, setClosing] = useState<string | null>(null);
  const dirty = useRef(new Set<string>());
  const { request, consumed } = pages;
  useEffect(() => {
    if (!request) return;
    const existing = tabs.find((tab) => tab.kind === "page" && tab.pageId === request.pageId);
    const id = existing?.id ?? `page:${request.pageId}`;
    setTabs((current) => {
      const found = current.find((tab) => tab.kind === "page" && tab.pageId === request.pageId);
      if (!found) return [...current, { id, kind: "page", botId, groupId, ...request }];
      if (found.kind !== "page" || found.mode === request.mode || dirty.current.has(found.id))
        return current;
      return current.map((tab) => (tab.id === found.id ? { ...tab, mode: request.mode } : tab));
    });
    setSelected(id);
    consumed();
  }, [request, consumed, tabs, botId, groupId]);
  useEffect(() => {
    if (!browserRequest) return;
    const { id, url, title, spaceId, botId } = browserRequest;
    setTabs((current) => {
      const tab: Tab = {
        id,
        kind: "browser",
        title: title || t`Browser`,
        url,
        native: true,
        scope: { spaceId, botId },
      };
      return current.some((item) => item.id === id)
        ? current.map((item) => (item.id === id ? tab : item))
        : [...current, tab];
    });
    setSelected(id);
    onBrowserConsumed?.();
  }, [browserRequest, onBrowserConsumed, t]);
  const currentPage = tabs.find((tab) => tab.id === selected);
  const pageContext =
    visible &&
    currentPage?.kind === "page" &&
    currentPage.pageId &&
    ((botId && currentPage.botId === botId) || (groupId && currentPage.groupId === groupId))
      ? { id: currentPage.pageId, title: currentPage.title }
      : null;
  useEffect(() => {
    session?.setAsidePage(pageContext);
    return () => session?.setAsidePage(null);
  }, [session, pageContext?.id, pageContext?.title]);
  const allIds = useRef(new Set<string>());
  for (const tab of tabs) allIds.current.add(tab.id);
  useEffect(
    () => () => {
      if (!bridge) return;
      for (const id of allIds.current) void bestEffort("close desktop pane", bridge.close(id));
    },
    [bridge],
  );
  useEffect(() => {
    try {
      localStorage.setItem(
        key,
        JSON.stringify(tabs.filter((tab) => tab.kind === "page" && tab.pageId)),
      );
    } catch {
      /* Storage can be disabled. Saved pages remain available in the chat's pages. */
    }
  }, [tabs, key]);

  function add(kind: Tab["kind"]) {
    const id = crypto.randomUUID();
    const tab: Tab =
      kind === "page"
        ? { id, kind, title: t`Untitled page`, botId, groupId }
        : kind === "browser"
          ? {
              id,
              kind,
              title: t`Browser`,
              scope: spaceId && botId ? { spaceId, botId } : undefined,
            }
          : { id, kind, title: t`Terminal` };
    setTabs((current) => [...current, tab]);
    setSelected(id);
  }
  function close(id: string) {
    if (bridge) void bestEffort("close desktop pane", bridge.close(id));
    dirty.current.delete(id);
    const remaining = tabs.filter((tab) => tab.id !== id);
    setTabs(remaining);
    if (selected === id) setSelected(remaining.at(-1)?.id ?? null);
    setClosing(null);
  }
  const choices = (
    <>
      {bridge ? (
        <>
          <DropdownMenuItem onClick={() => add("browser")}>
            <Globe className="size-4" />
            <Trans>Enter a URL</Trans>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => add("terminal")}>
            <SquareTerminal className="size-4" />
            <Trans>Terminal</Trans>
          </DropdownMenuItem>
        </>
      ) : null}
      <DropdownMenuItem disabled={!botId && !groupId} onClick={() => add("page")}>
        <FileText className="size-4" />
        <Trans>New page</Trans>
      </DropdownMenuItem>
    </>
  );
  const rename = (id: string, title: string) =>
    setTabs((current) =>
      current.map((tab) => (tab.id === id && tab.title !== title ? { ...tab, title } : tab)),
    );
  const changeMode = (id: string, mode: AsidePageMode) =>
    setTabs((current) =>
      current.map((tab) => (tab.id === id && tab.kind === "page" ? { ...tab, mode } : tab)),
    );
  const saved = (id: string, page: { pageId: string; title: string }) =>
    setTabs((current) =>
      current.map((tab) =>
        tab.id === id && tab.kind === "page"
          ? { ...tab, title: page.title, pageId: page.pageId }
          : tab,
      ),
    );
  const loaded = (id: string, page: PageDetail) =>
    setTabs((current) => {
      const tab = current.find((tab) => tab.id === id);
      if (
        tab?.kind !== "page" ||
        (tab.title === page.title &&
          tab.botId === (page.botId ?? undefined) &&
          tab.groupId === (page.groupId ?? undefined))
      )
        return current;
      return current.map((tab) =>
        tab.id === id
          ? {
              ...tab,
              title: page.title,
              botId: page.botId ?? undefined,
              groupId: page.groupId ?? undefined,
            }
          : tab,
      );
    });
  return (
    <div
      className={`min-h-0 flex-1 flex-col ${visible ? "flex" : "hidden"}`}
      data-testid="desktop-aside"
    >
      <div className="flex shrink-0 items-center gap-1 border-b border-border p-2">
        <Tabs
          value={selected}
          onValueChange={(value) => setSelected(value as string)}
          className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
        >
          <TabsList aria-label={t`Side panel tabs`}>
            {tabs.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id} className="max-w-48">
                <span className="truncate">{tab.title}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {selected ? (
          <IconTooltip label={t`Close tab`}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t`Close tab`}
              onClick={() => (dirty.current.has(selected) ? setClosing(selected) : close(selected))}
            >
              <X className="size-4" />
            </Button>
          </IconTooltip>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon" aria-label={t`Add tab`} />}
          >
            <Plus className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">{choices}</DropdownMenuContent>
        </DropdownMenu>
        <IconTooltip label={expanded ? t`Restore panel` : t`Expand panel`}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={expanded ? t`Restore panel` : t`Expand panel`}
            onClick={onExpand}
          >
            {expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </Button>
        </IconTooltip>
        <IconTooltip label={t`Close panel`}>
          <Button variant="ghost" size="icon" aria-label={t`Close panel`} onClick={onClose}>
            <PanelRightClose className="size-4" />
          </Button>
        </IconTooltip>
      </div>
      {!tabs.length ? (
        <div className="m-auto flex w-full max-w-xs flex-col gap-1 p-6">
          {bridge ? (
            <>
              <Button variant="ghost" className="justify-start" onClick={() => add("browser")}>
                <Globe className="size-4" />
                <Trans>Enter a URL</Trans>
              </Button>
              <Button variant="ghost" className="justify-start" onClick={() => add("terminal")}>
                <SquareTerminal className="size-4" />
                <Trans>Terminal</Trans>
              </Button>
            </>
          ) : null}
          <Button
            variant="ghost"
            className="justify-start"
            disabled={!botId && !groupId}
            onClick={() => add("page")}
          >
            <FileText className="size-4" />
            <Trans>New page</Trans>
          </Button>
        </div>
      ) : null}
      {tabs.map((tab) => (
        <div
          key={tab.id}
          className={`min-h-0 flex-1 flex-col ${tab.id === selected ? "flex" : "hidden"}`}
          role="tabpanel"
          aria-label={tab.title}
        >
          <Suspense fallback={null}>
            {tab.kind === "browser" && bridge ? (
              <BrowserPane
                id={tab.id}
                bridge={bridge}
                initialUrl={tab.url}
                alreadyOpen={tab.native}
                scope={tab.scope}
                visible={visible && tab.id === selected}
                onTitle={(title) => rename(tab.id, title)}
              />
            ) : null}
            {tab.kind === "terminal" && bridge ? (
              <TerminalPane id={tab.id} bridge={bridge} visible={visible && tab.id === selected} />
            ) : null}
            {tab.kind === "page" && tab.pageId && tab.mode === "read" ? (
              <PageReader
                pageId={tab.pageId}
                active={visible && tab.id === selected}
                onEdit={() => changeMode(tab.id, "edit")}
                onClose={() => close(tab.id)}
                onLoaded={(page) => loaded(tab.id, page)}
              />
            ) : tab.kind === "page" ? (
              <PageEditor
                pageId={tab.pageId}
                botId={tab.botId}
                groupId={tab.groupId}
                onSaved={(page) => saved(tab.id, page)}
                onRead={() => changeMode(tab.id, "read")}
                onDirty={(value) => {
                  if (value) dirty.current.add(tab.id);
                  else dirty.current.delete(tab.id);
                }}
              />
            ) : null}
          </Suspense>
        </div>
      ))}
      {closing ? (
        <ConfirmDialog
          title={<Trans>Discard unsaved changes?</Trans>}
          confirmLabel={<Trans>Discard</Trans>}
          onCancel={() => setClosing(null)}
          onConfirm={() => close(closing)}
        />
      ) : null}
    </div>
  );
}
