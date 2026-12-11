import { useLingui } from "@lingui/react/macro";
import type { PageDetail, PageTextEdit } from "@rakazo/contracts";
import { pageTextEditsMessage } from "@rakazo/contracts";
import { webTokensForAppearance } from "@rakazo/ui-tokens";
import { useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";
import { SandboxedHtmlPreview } from "../../components/media/sandboxed-html-preview";
import { NativeActionButton } from "../../components/native/native-action-button";
import { currentApiBase } from "../../lib/api/api";
import { errorText } from "../../lib/api/user-error";
import { useMobileTokens, useResolvedAppearance } from "../../lib/native/native";
import { useScreenHeader } from "../../lib/navigation/screen-header";
import { PageLoadFailure } from "../../lib/pages/page-load-failure";
import { usePageReviewSignals } from "../../lib/pages/page-review-reads";
import { pageDocument, pageMessage } from "../../lib/pages/pages";
import { rpcQuery, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";

export default function PageEditScreen() {
  const { pageId } = useLocalSearchParams<{ pageId: string }>();
  return <PageEditor key={pageId} pageId={pageId} />;
}

function PageEditor({ pageId }: { pageId: string }) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const theme = useResolvedAppearance();
  const background = webTokensForAppearance(theme).background;
  const router = useRouter();
  const read = rpcQuery("pages/get", { pageId });
  const page = useScreenQuery(read);
  usePageReviewSignals();
  const [initial, setInitial] = useState<PageDetail | null>(null);
  if (!initial && page.data) setInitial(page.data);
  const edits = useRef<PageTextEdit[] | undefined>(undefined);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<"saved" | "discard" | null>(null);
  useEffect(() => {
    if (leaving === "saved") router.back();
  }, [leaving, router]);
  const editLabel = t`Page text`;
  const errorTitle = t`This page couldn't be shown.`;
  const document = useScreenQuery(
    {
      gcTime: 0,
      queryKey: [...read.queryKey, "text-editor", initial?.version, theme, editLabel, errorTitle],
      queryFn: () =>
        pageDocument(currentApiBase(), { ...initial!, pageId }, theme, errorTitle, {
          editText: editLabel,
          textEdits: edits.current,
          state: initial?.readerState,
        }),
    },
    { enabled: initial !== null, onFocus: false, onForeground: false },
  );
  const newer = Boolean(initial && page.data && initial.version !== page.data.version);
  const save = useSave({
    save: (_: undefined, send) =>
      send("pages/saveText", {
        pageId,
        version: initial!.version,
        edits: edits.current ?? [],
      }),
    stale: [read.queryKey, rpcQuery("pages/list", {}).queryKey],
    onSaved: () => {
      setDirty(false);
      setLeaving("saved");
    },
    onFailed: () => void page.refetch(),
    closesScreen: true,
  });
  useScreenHeader({
    title: t`Edit page`,
    action: {
      label: t`Save`,
      busy: save.pending,
      disabled: !dirty || newer || !initial,
      onPress: () => save.run(undefined),
    },
  });
  usePreventRemove((dirty || save.pending) && !leaving, ({ repeat }) => {
    if (save.pending) return;
    Alert.alert(t`Discard unsaved changes?`, undefined, [
      { text: t`Cancel`, style: "cancel" },
      {
        text: t`Discard`,
        style: "destructive",
        onPress: () => {
          setLeaving("discard");
          repeat();
        },
      },
    ]);
  });
  function reload() {
    const apply = () => {
      setInitial(page.data ?? null);
      edits.current = undefined;
      setDirty(false);
      save.reset();
    };
    if (!dirty) {
      apply();
      return;
    }
    Alert.alert(t`Discard unsaved changes?`, undefined, [
      { text: t`Cancel`, style: "cancel" },
      { text: t`Reload page`, style: "destructive", onPress: apply },
    ]);
  }
  return (
    <View style={[styles.screen, { backgroundColor: background }]}>
      {save.error ? (
        <Text accessibilityRole="alert" style={{ color: tokens.destructive }}>
          {errorText(save.error, t`Could not save`)}
        </Text>
      ) : null}
      {newer ? (
        <View>
          <Text style={{ color: tokens.foreground }}>{t`This page changed.`}</Text>
          <NativeActionButton label={t`Reload page`} onPress={reload} disabled={save.pending} />
        </View>
      ) : null}
      {document.data ? (
        <View style={styles.screen} pointerEvents={save.pending ? "none" : "auto"}>
          <SandboxedHtmlPreview
            key={initial?.version}
            html={document.data}
            background={background}
            onMessage={(data) => {
              if (save.pending) return;
              const message = pageTextEditsMessage(pageMessage(data));
              if (message) {
                edits.current = message.edits;
                setDirty(message.dirty);
              }
            }}
          />
        </View>
      ) : page.isError || document.isError ? (
        <PageLoadFailure
          error={page.error ?? document.error}
          fallback={t`Could not load this page.`}
          gone={t`This page isn't available`}
          onRetry={() => {
            void page.refetch();
            if (initial) void document.refetch();
          }}
        />
      ) : (
        <ActivityIndicator color={tokens.mutedForeground} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1 } });
