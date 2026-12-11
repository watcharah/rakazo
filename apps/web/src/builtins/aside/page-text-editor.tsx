import { Trans, useLingui } from "@lingui/react/macro";
import type { PageDetail, PageTextEdit } from "@rakazo/contracts";
import { pageTextEditsMessage } from "@rakazo/contracts";
import { Button, Spinner } from "@rakazo/ui-web";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { SandboxedHtmlViewer } from "../../components/messages/SandboxedHtmlViewer";
import { Notice } from "../../components/Notice";
import { usePageDocument, useReviewedPageContent } from "../../lib/pages/pages";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { useEventListener } from "../../lib/use-event-listener";

export default function PageTextEditor({
  page,
  onSaved,
  onDirty,
  onRead,
}: {
  page: PageDetail;
  onSaved: (page: { pageId: string; title: string; version: number }) => void;
  onDirty: (dirty: boolean) => void;
  onRead: () => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const [initial, setInitial] = useState(page);
  const [dirty, setDirty] = useState(false);
  const edits = useRef<PageTextEdit[] | undefined>(undefined);
  const [discard, setDiscard] = useState<"read" | "reload" | null>(null);
  const content = useReviewedPageContent(initial.id, initial);
  const viewer = usePageDocument(
    content,
    "card",
    false,
    0,
    false,
    undefined,
    initial.readerState,
    false,
    false,
    t`Page text`,
    edits,
  );
  const save = useSave<void, { pageId: string; title: string; version: number }>({
    save: (_, rpc) =>
      rpc.pages.saveText({
        pageId: initial.id,
        version: initial.version,
        edits: edits.current ?? [],
      }),
    stale: [queries.pages.get.key(), queries.pages.list.key(), queries.pageReviews.get.key()],
    onSaved: (saved) => {
      onDirty(false);
      onSaved(saved);
      onRead();
    },
    onFailed: () => queryClient.invalidateQueries({ queryKey: queries.pages.get.key() }),
    closesScreen: true,
  });
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEventListener(dirty ? window : null, "beforeunload", (event) => {
    event.preventDefault();
  });
  const newer = page.version !== initial.version;
  function reload() {
    if (page.document) {
      onDirty(false);
      onRead();
      return;
    }
    setInitial(page);
    setDirty(false);
    edits.current = undefined;
    setDiscard(null);
    save.reset();
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="page-text-editor">
      <div className="flex items-center justify-end gap-2 border-b border-border p-2">
        <Button
          variant="ghost"
          size="sm"
          disabled={save.pending}
          onClick={() => (dirty ? setDiscard("read") : onRead())}
        >
          <Trans>Cancel</Trans>
        </Button>
        <Button size="sm" disabled={!dirty || save.pending || newer} onClick={() => save.run()}>
          <Trans>Save</Trans>
        </Button>
      </div>
      {save.error ? <Notice tone="error">{save.error.message}</Notice> : null}
      {newer ? (
        <Notice tone="warning">
          <Trans>This page changed.</Trans>{" "}
          <Button
            variant="link"
            size="sm"
            disabled={save.pending}
            onClick={() => (dirty ? setDiscard("reload") : reload())}
          >
            <Trans>Reload page</Trans>
          </Button>
        </Notice>
      ) : null}
      <div
        className={`min-h-0 flex-1 ${save.pending ? "pointer-events-none" : ""}`}
        inert={save.pending}
      >
        {viewer.document ? (
          <SandboxedHtmlViewer
            key={initial.version}
            html={viewer.document}
            title={initial.title}
            className="bg-transparent"
            onFrameMessage={(data) => {
              if (save.pending) return;
              const message = pageTextEditsMessage(data);
              if (message) {
                edits.current = message.edits;
                setDirty(message.dirty);
              }
            }}
          />
        ) : viewer.failed ? (
          <Notice tone="error">
            <Trans>This page couldn't be shown.</Trans>{" "}
            <Button variant="link" size="sm" onClick={viewer.retry}>
              <Trans>Try again</Trans>
            </Button>
          </Notice>
        ) : (
          <Spinner />
        )}
      </div>
      {discard ? (
        <ConfirmDialog
          title={<Trans>Discard unsaved changes?</Trans>}
          confirmLabel={<Trans>Discard</Trans>}
          onCancel={() => setDiscard(null)}
          onConfirm={() => {
            if (discard === "reload") reload();
            else {
              onDirty(false);
              onRead();
            }
          }}
        />
      ) : null}
    </div>
  );
}
