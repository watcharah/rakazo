import { Trans, useLingui } from "@lingui/react/macro";
import { PAGE_TITLE_MAX_LENGTH } from "@rakazo/contracts";
import type { PageDocumentDetail, PageDocumentNode } from "@rakazo/contracts/builtins/aside";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Spinner,
} from "@rakazo/ui-web";
import { hashKey, useQuery } from "@tanstack/react-query";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Bold, Code, Eye, Heading, Italic, List, ListOrdered } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { IconTooltip } from "../../components/IconTooltip";
import { Notice } from "../../components/Notice";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { useEventListener } from "../../lib/use-event-listener";
import "./page-editor.css";

const EMPTY: PageDocumentNode = { type: "doc", content: [{ type: "paragraph" }] };
const PageTextEditor = lazy(() => import("./page-text-editor"));

type PageEditorProps = {
  pageId?: string;
  botId?: string;
  groupId?: string;
  onSaved: (page: { pageId: string; title: string; version: number }) => void;
  onDirty: (dirty: boolean) => void;
  onRead: () => void;
};

export default function PageEditor(props: PageEditorProps) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const page = useQuery({
    ...queries.pages.get.queryOptions({ input: { pageId: props.pageId ?? "" } }),
    enabled: Boolean(props.pageId),
  });
  const [documentMode, setDocumentMode] = useState<boolean | null>(null);
  if (documentMode === null && page.data) setDocumentMode(Boolean(page.data.document));
  if (!props.pageId) return <DocumentPageEditor {...props} />;
  if (page.isPending) return <Spinner />;
  if (!page.data)
    return (
      <Notice tone="error">
        {t`Couldn't load this page.`}
        <Button variant="link" onClick={() => void page.refetch()}>{t`Try again`}</Button>
      </Notice>
    );
  return documentMode ? (
    <DocumentPageEditor {...props} />
  ) : (
    <Suspense fallback={<Spinner />}>
      <PageTextEditor
        page={page.data}
        onSaved={props.onSaved}
        onDirty={props.onDirty}
        onRead={props.onRead}
      />
    </Suspense>
  );
}

function DocumentPageEditor({ pageId, botId, groupId, onSaved, onDirty, onRead }: PageEditorProps) {
  const queries = useSpaceQueries();
  const page = useQuery({
    ...queries.pages.document.queryOptions({ input: { pageId: pageId ?? "" } }),
    enabled: Boolean(pageId),
  });
  if (pageId && page.isPending)
    return (
      <div className="grid flex-1 place-items-center">
        <Spinner />
      </div>
    );
  if (pageId && page.isError && page.data === undefined)
    return (
      <div className="p-5">
        <Notice tone="error">
          <Trans>Couldn't load this page.</Trans>
        </Notice>
        <Button variant="ghost" onClick={() => void page.refetch()}>
          <Trans>Try again</Trans>
        </Button>
      </div>
    );
  return (
    <DocumentEditor
      initial={page.data}
      botId={botId}
      groupId={groupId}
      onSaved={onSaved}
      onDirty={onDirty}
      onRead={onRead}
    />
  );
}

function DocumentEditor({
  initial,
  botId,
  groupId,
  onSaved,
  onDirty,
  onRead,
}: {
  initial?: PageDocumentDetail;
  botId?: string;
  groupId?: string;
  onSaved: (page: PageDocumentDetail) => void;
  onDirty: (dirty: boolean) => void;
  onRead: () => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const [saved, setSaved] = useState(initial);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [reloading, setReloading] = useState(false);
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: false })],
    content: initial?.document ?? EMPTY,
    editorProps: {
      attributes: {
        class: "page-document-editor outline-none min-h-64",
        "aria-label": t`Page content`,
        role: "textbox",
        "aria-multiline": "true",
      },
    },
  });
  const document = useEditorState({ editor, selector: ({ editor }) => editor?.getJSON() }) as
    | PageDocumentNode
    | undefined;
  const dirty =
    title !== (saved?.title ?? "") ||
    hashKey([document ?? EMPTY]) !== hashKey([saved?.document ?? EMPTY]);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  const save = useSave({
    save: (input: { title: string; document: PageDocumentNode }, rpc) =>
      saved
        ? rpc.pages.saveDocument({ ...input, pageId: saved.pageId, version: saved.version })
        : rpc.pages.createDocument({ ...input, ...(groupId ? { groupId } : { botId }) }),
    stale: [queries.pages.list.key(), queries.pages.get.key(), queries.pages.document.key()],
    onSaved: (page) => {
      setSaved(page);
      setTitle(page.title);
      onSaved(page);
    },
  });
  const newer = initial && saved && initial.version > saved.version;
  function reload() {
    if (!initial || !editor) return;
    editor.commands.setContent(initial.document);
    setSaved(initial);
    setTitle(initial.title);
    setReloading(false);
    save.reset();
  }
  useEffect(() => {
    if (newer && !dirty && !save.pending) reload();
  }, [initial, dirty, save.pending]);
  useEffect(() => {
    editor?.setEditable(!save.pending);
  }, [editor, save.pending]);
  useEventListener(dirty ? window : null, "beforeunload", (event) => {
    event.preventDefault();
  });
  const savePage = () =>
    save.run({
      title: title.trim() || t`Untitled page`,
      document: (editor?.getJSON() as PageDocumentNode) ?? EMPTY,
    });
  const template = (heading: string, items: string[], list = true) =>
    editor?.commands.setContent({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: heading }] },
        ...(list
          ? [
              {
                type: "bulletList",
                content: items.map((text) => ({
                  type: "listItem",
                  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
                })),
              },
            ]
          : items.map((text) => ({
              type: "heading",
              attrs: { level: 3 },
              content: [{ type: "text", text }],
            }))),
        { type: "paragraph" },
      ],
    });
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 border-b border-border px-3 py-2">
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={save.pending}
            render={<Button variant="ghost" size="icon" aria-label={t`Text style`} />}
          >
            <Heading className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onClick={() => editor?.chain().focus().setParagraph().run()}>
              <Trans>Text</Trans>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
            >
              <Trans>Heading</Trans>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {[
          {
            label: t`Bold`,
            Icon: Bold,
            run: () => editor?.chain().focus().toggleBold().run(),
            active: editor?.isActive("bold"),
          },
          {
            label: t`Italic`,
            Icon: Italic,
            run: () => editor?.chain().focus().toggleItalic().run(),
            active: editor?.isActive("italic"),
          },
          {
            label: t`Bullet list`,
            Icon: List,
            run: () => editor?.chain().focus().toggleBulletList().run(),
            active: editor?.isActive("bulletList"),
          },
          {
            label: t`Numbered list`,
            Icon: ListOrdered,
            run: () => editor?.chain().focus().toggleOrderedList().run(),
            active: editor?.isActive("orderedList"),
          },
          {
            label: t`Code block`,
            Icon: Code,
            run: () => editor?.chain().focus().toggleCodeBlock().run(),
            active: editor?.isActive("codeBlock"),
          },
        ].map(({ label, Icon, run, active }) => (
          <IconTooltip key={label} label={label}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={label}
              aria-pressed={active}
              onClick={run}
              disabled={save.pending}
            >
              <Icon className="size-4" />
            </Button>
          </IconTooltip>
        ))}
        {saved ? (
          <IconTooltip label={t`View page`}>
            <Button
              variant="ghost"
              size="icon"
              className="ms-auto"
              aria-label={t`View page`}
              disabled={dirty || save.pending}
              onClick={onRead}
            >
              <Eye className="size-4" />
            </Button>
          </IconTooltip>
        ) : null}
        <Button
          size="sm"
          className={saved ? undefined : "ms-auto"}
          disabled={save.pending || (!dirty && Boolean(saved))}
          onClick={savePage}
        >
          <Trans>Save</Trans>
        </Button>
      </div>
      <div className="rk-scroll min-h-0 flex-1 overflow-y-auto p-6 md:px-8">
        <div className="mx-auto max-w-2xl">
          <input
            aria-label={t`Page title`}
            placeholder={t`Untitled page`}
            value={title}
            maxLength={PAGE_TITLE_MAX_LENGTH}
            disabled={save.pending}
            onChange={(event) => setTitle(event.target.value)}
            className="mb-5 w-full bg-transparent text-heading1 font-semibold outline-none placeholder:text-muted-foreground"
          />
          {editor?.isEmpty && !saved ? (
            <div className="mb-6 flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => template(t`To-do list`, [t`First task`])}
              >
                <Trans>To-do list</Trans>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  template(t`Project tracker`, [t`Goals`, t`Tasks`, t`Progress`], false)
                }
              >
                <Trans>Project tracker</Trans>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => template(t`Weekly update`, [t`Highlights`, t`Next steps`], false)}
              >
                <Trans>Weekly update</Trans>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => template(t`Feedback tracker`, [t`Feedback`, t`Follow-up`], false)}
              >
                <Trans>Feedback tracker</Trans>
              </Button>
            </div>
          ) : null}
          {save.error ? <Notice tone="error">{save.error.message}</Notice> : null}
          {newer ? (
            <Notice tone="warning">
              <Trans>This page changed.</Trans>{" "}
              <Button
                variant="link"
                size="sm"
                onClick={() => (dirty ? setReloading(true) : reload())}
              >
                <Trans>Reload page</Trans>
              </Button>
            </Notice>
          ) : null}
          <EditorContent editor={editor} />
        </div>
      </div>
      {reloading ? (
        <ConfirmDialog
          title={<Trans>Discard unsaved changes?</Trans>}
          confirmLabel={<Trans>Reload page</Trans>}
          onCancel={() => setReloading(false)}
          onConfirm={reload}
        />
      ) : null}
    </div>
  );
}
