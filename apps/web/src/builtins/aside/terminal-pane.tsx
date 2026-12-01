import { Trans, useLingui } from "@lingui/react/macro";
import type { DesktopAside } from "@rakazo/contracts/builtins/aside";
import { bestEffort } from "@rakazo/logging/best-effort";
import { Button } from "@rakazo/ui-web";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import { useEffect, useRef, useState } from "react";
import { Notice } from "../../components/Notice";
import "@xterm/xterm/css/xterm.css";

export default function TerminalPane({
  id,
  bridge,
  visible,
}: {
  id: string;
  bridge: DesktopAside;
  visible: boolean;
}) {
  const { t } = useLingui();
  const label = t`Local terminal`;
  const terminalLabel = useRef(label);
  terminalLabel.current = label;
  const element = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"opening" | "ready" | "failed" | "exited">("opening");
  useEffect(() => {
    if (!element.current) return;
    let active = true;
    let ready = false;
    const host = element.current;
    const colors = getComputedStyle(host);
    const terminal = new Terminal({
      scrollback: 2000,
      fontSize: 13,
      theme: {
        background: colors.getPropertyValue("--background").trim(),
        foreground: colors.getPropertyValue("--foreground").trim(),
        cursor: colors.getPropertyValue("--foreground").trim(),
      },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(host);
    terminal.textarea?.setAttribute("aria-label", terminalLabel.current);
    const size = () => {
      if (!host.clientWidth || !host.clientHeight) return;
      fit.fit();
      if (ready)
        void bestEffort("resize local terminal", bridge.resize(id, terminal.cols, terminal.rows));
    };
    const resize = new ResizeObserver(size);
    resize.observe(host);
    const unsubscribe = bridge.onEvent((event) => {
      if (event.id !== id) return;
      if (event.type === "output")
        terminal.write(event.data, () => {
          if (active)
            void bestEffort(
              "acknowledge terminal output",
              bridge.acknowledge(id, event.data.length),
            );
        });
      if (event.type === "exit") {
        ready = false;
        setStatus("exited");
      }
    });
    const input = terminal.onData((data) => {
      if (ready) void bestEffort("write local terminal", bridge.write(id, data));
    });
    setStatus("opening");
    // StrictMode replays effects before microtasks. Only the surviving mount opens a shell.
    void Promise.resolve()
      .then(async () => {
        if (!active) return;
        const opened = await bridge.open({ id, kind: "terminal" });
        if (!active) {
          if (opened) void bestEffort("close local terminal", bridge.close(id));
          return;
        }
        ready = opened;
        setStatus(opened ? "ready" : "failed");
        if (opened) {
          size();
          terminal.focus();
        }
      })
      .catch(() => {
        if (active) setStatus("failed");
      });
    return () => {
      active = false;
      ready = false;
      resize.disconnect();
      unsubscribe();
      input.dispose();
      terminal.dispose();
      void bestEffort("close local terminal", bridge.close(id));
    };
  }, [id, bridge, attempt]);
  useEffect(() => {
    element.current?.querySelector("textarea")?.setAttribute("aria-label", label);
  }, [label]);
  return (
    <div className="flex min-h-0 flex-1 flex-col p-3" hidden={!visible}>
      {status === "failed" || status === "exited" ? (
        <div className="mb-3 space-y-2">
          {status === "failed" ? (
            <Notice tone="error">
              <Trans>The local terminal didn't open.</Trans>
            </Notice>
          ) : (
            <p className="text-body-sm text-muted-foreground">
              <Trans>Terminal session ended.</Trans>
            </p>
          )}
          <Button variant="secondary" size="sm" onClick={() => setAttempt((value) => value + 1)}>
            <Trans>Open terminal</Trans>
          </Button>
        </div>
      ) : null}
      <div ref={element} className="min-h-0 flex-1" />
    </div>
  );
}
