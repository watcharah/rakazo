import { Trans, useLingui } from "@lingui/react/macro";
import type { DesktopAside, DesktopBrowserScope } from "@rakazo/contracts/builtins/aside";
import { bestEffort } from "@rakazo/logging/best-effort";
import { Button, Field, FieldGroup, FieldLabel, Input } from "@rakazo/ui-web";
import { ArrowLeft, ArrowRight, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { IconTooltip } from "../../components/IconTooltip";
import { Notice } from "../../components/Notice";

export default function BrowserPane({
  id,
  bridge,
  visible,
  onTitle,
  initialUrl,
  alreadyOpen = false,
  scope,
}: {
  initialUrl?: string;
  alreadyOpen?: boolean;
  scope?: DesktopBrowserScope;
  id: string;
  bridge: DesktopAside;
  visible: boolean;
  onTitle: (title: string) => void;
}) {
  const { t } = useLingui();
  const [address, setAddress] = useState(initialUrl ?? "");
  const [opened, setOpened] = useState(alreadyOpen);
  const [state, setState] = useState({ back: false, forward: false, failed: false });
  const [error, setError] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const opening = useRef(false);
  useEffect(() => {
    if (initialUrl) setAddress(initialUrl);
    if (alreadyOpen) setOpened(true);
  }, [initialUrl, alreadyOpen]);
  useEffect(
    () =>
      bridge.onEvent((event) => {
        if (event.id !== id || event.type !== "browser") return;
        setState(event);
        if (event.url) setAddress(event.url);
        if (event.title) onTitle(event.title);
      }),
    [bridge, id, onTitle],
  );
  useEffect(() => {
    const element = viewport.current;
    if (!element || !opened) return;
    if (!visible) {
      void bestEffort("hide desktop browser", bridge.viewport(id, null));
      return;
    }
    let previous = "";
    const position = () => {
      // Native views are above the DOM. Hide them while any app popup is on screen.
      const popup = document.querySelector(
        '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]',
      );
      const rect = element.getBoundingClientRect();
      const bounds =
        visible && !popup && rect.width > 0 && rect.height > 0
          ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
          : null;
      const key = JSON.stringify(bounds);
      if (key === previous) return;
      previous = key;
      void bestEffort("position desktop browser", bridge.viewport(id, bounds));
    };
    const resize = new ResizeObserver(position);
    resize.observe(element);
    const mutations = new MutationObserver(position);
    mutations.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["hidden", "style", "class", "data-state"],
    });
    position();
    return () => {
      resize.disconnect();
      mutations.disconnect();
      void bestEffort("hide desktop browser", bridge.viewport(id, null));
    };
  }, [bridge, id, visible, opened]);
  async function navigate(action?: string) {
    if (opening.current) return;
    const raw = address.trim();
    const url = action ?? (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(raw) ? raw : `https://${raw}`);
    if (!action && !raw) return;
    opening.current = true;
    try {
      const ok = opened
        ? await bridge.navigate(id, url)
        : await bridge.open({ id, kind: "browser", url, scope });
      setError(!ok);
      if (ok) setOpened(true);
    } catch {
      setError(true);
    } finally {
      opening.current = false;
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <form
        className="flex items-end gap-1 border-b border-border p-3"
        onSubmit={(event) => {
          event.preventDefault();
          void navigate();
        }}
      >
        {opened ? (
          <>
            <IconTooltip label={t`Back`}>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t`Back`}
                disabled={!state.back}
                onClick={() => void navigate("back")}
              >
                <ArrowLeft className="size-4" />
              </Button>
            </IconTooltip>
            <IconTooltip label={t`Forward`}>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t`Forward`}
                disabled={!state.forward}
                onClick={() => void navigate("forward")}
              >
                <ArrowRight className="size-4" />
              </Button>
            </IconTooltip>
            <IconTooltip label={t`Reload`}>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t`Reload`}
                onClick={() => void navigate("reload")}
              >
                <RotateCw className="size-4" />
              </Button>
            </IconTooltip>
          </>
        ) : null}
        <FieldGroup className="min-w-0 flex-1">
          <Field>
            <FieldLabel className="sr-only" htmlFor={`address-${id}`}>
              <Trans>URL</Trans>
            </FieldLabel>
            <Input
              id={`address-${id}`}
              aria-label={t`URL`}
              placeholder={t`Enter a URL`}
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
          </Field>
        </FieldGroup>
        <Button type="submit" variant="secondary">
          <Trans>Open</Trans>
        </Button>
      </form>
      {error || state.failed ? (
        <div className="p-4">
          <Notice tone="error">
            {error ? (
              <Trans>Enter a valid HTTP or HTTPS URL.</Trans>
            ) : (
              <Trans>Couldn't load this website. Check the address and try again.</Trans>
            )}
          </Notice>
        </div>
      ) : null}
      <div ref={viewport} className="min-h-0 flex-1" />
    </div>
  );
}
