import { Trans, useLingui } from "@lingui/react/macro";
import type { ManagedResource, ResourceSnapshot } from "@rakazo/core/resource-admin";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  OptionSelect,
  SectionHeading,
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@rakazo/ui-web";
import { toast } from "@rakazo/ui-web/components/ui/sonner";
import {
  Activity,
  Box,
  Check,
  ChevronRight,
  Cpu,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  MemoryStick,
  Menu,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sun,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../api.js";
import { AdminPasswordPage } from "./AdminPasswordPage.js";
import { AdminUsersPage } from "./AdminUsersPage.js";

const gb = (mb: number) => `${(mb / 1024).toLocaleString("th", { maximumFractionDigits: 2 })} GB`;
type Editor = "new" | ManagedResource | null;

export function AdminResourcesPage() {
  const { t } = useLingui();
  const [snapshot, setSnapshot] = useState<ResourceSnapshot | null>(null);
  const [session, setSession] = useState<"loading" | "in" | "out">("loading");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [space, setSpace] = useState("all");
  const [view, setView] = useState(
    ["#overview", "#password", "#users"].includes(window.location.hash)
      ? window.location.hash.slice(1)
      : "resources",
  );
  const [editor, setEditor] = useState<Editor>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [dark, setDark] = useState(document.documentElement.dataset.theme === "dark");
  const loadSequence = useRef(0);
  const [menuOpen, setMenuOpen] = useState(false);

  function signedOut() {
    loadSequence.current++;
    setSession("out");
    setSnapshot(null);
    setEditor(null);
    setMenuOpen(false);
  }

  async function load() {
    const sequence = ++loadSequence.current;
    setLoading(true);
    try {
      const value = await api<ResourceSnapshot>("resources");
      if (sequence !== loadSequence.current) return;
      setSnapshot(value);
      setSession("in");
      setError("");
    } catch (cause) {
      if (sequence !== loadSequence.current) return;
      if (cause instanceof ApiError && cause.status === 401) {
        setSession("out");
        setSnapshot(null);
        setMenuOpen(false);
      } else {
        setError(cause instanceof Error ? cause.message : t`เชื่อมต่อไม่สำเร็จ`);
        setSession("in");
      }
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1001px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMenuOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (session !== "in") return;
    const events = new EventSource("/admin/api/notifications/subscribe");
    events.addEventListener("resources", load);
    events.onerror = () => {
      void load();
    };
    const catchUp = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener("focus", catchUp);
    document.addEventListener("visibilitychange", catchUp);
    return () => {
      events.close();
      window.removeEventListener("focus", catchUp);
      document.removeEventListener("visibilitychange", catchUp);
    };
  }, [session]);
  useEffect(() => {
    const change = () => {
      const hash = window.location.hash;
      if (["#overview", "#resources", "#password", "#users"].includes(hash)) {
        setView(hash.slice(1));
        setMenuOpen(false);
      }
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);

  async function mutate(action: string, body: unknown) {
    setPending(action);
    try {
      await api(`resources/${action}`, body);
      await load();
      toast.success(t`บันทึกแล้ว`);
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        loadSequence.current++;
        setSnapshot(null);
        setSession("out");
      }
      toast.error(cause instanceof Error ? cause.message : t`ทำรายการไม่สำเร็จ`);
      return false;
    } finally {
      setPending(null);
    }
  }

  if (session === "loading")
    return (
      <main className="grid min-h-screen place-items-center" aria-label={t`กำลังโหลด`}>
        <LoaderCircle className="size-6 animate-spin motion-reduce:animate-none" />
      </main>
    );
  if (session === "out") return <AdminLoginPage onLogin={load} />;

  const resources = snapshot?.resources ?? [];
  const spaces = [...new Set(resources.map((resource) => resource.space))];
  const allocated = resources.reduce(
    (sum, resource) => ({
      memoryMb: sum.memoryMb + resource.memoryMb,
      cpus: sum.cpus + resource.cpus,
    }),
    { memoryMb: 0, cpus: 0 },
  );
  const running = resources.filter((resource) => resource.state === "running").length;
  const filtered = resources.filter(
    (resource) =>
      (space === "all" || resource.space === space) &&
      `${resource.name} ${resource.space}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  const nav = [
    { key: "overview", label: t`ภาพรวม`, Icon: LayoutDashboard },
    { key: "resources", label: t`จัดสรร RAM / CPU`, Icon: HardDrive },
    { key: "users", label: t`จัดการผู้ใช้งาน`, Icon: Users },
    { key: "password", label: t`เปลี่ยนรหัสผ่าน`, Icon: KeyRound },
  ];

  const sidebarContent = (
    <>
      <div className="flex items-center gap-3 px-2 py-3">
        <div className="grid size-11 place-items-center rounded-xl bg-primary text-primary-foreground">
          <ShieldCheck className="size-6" />
        </div>
        <div>
          <div className="flex items-center gap-2 font-semibold text-heading3">
            Rakazo <Badge variant="secondary">ADMIN</Badge>
          </div>
          <p className="mt-1 text-body-sm text-muted-foreground">
            <Trans>ศูนย์จัดการทรัพยากร</Trans>
          </p>
        </div>
      </div>
      <div className="rounded-xl border border-border bg-muted/40 p-3">
        <p className="text-label text-muted-foreground">
          <Trans>พื้นที่ทำงาน</Trans>
        </p>
        <div className="mt-2 flex items-center justify-between font-medium">
          <Trans>ระบบแอดมินแยกชุด</Trans>
          <ShieldCheck className="size-4" />
        </div>
      </div>
      <nav aria-label={t`ศูนย์ผู้ดูแล`} className="space-y-2">
        <p className="px-3 pt-4 pb-2 text-label text-muted-foreground">
          <Trans>ศูนย์ผู้ดูแลระบบ</Trans>
        </p>
        {nav.map(({ key, label, Icon }) => (
          <a
            key={key}
            href={`#${key}`}
            onClick={() => setMenuOpen(false)}
            aria-current={view === key ? "page" : undefined}
            className={`admin-nav ${view === key ? "bg-accent text-foreground font-medium" : "text-muted-foreground"}`}
          >
            <Icon className="size-5" strokeWidth={1.75} aria-hidden="true" />
            {label}
            {view === key && <ChevronRight className="ml-auto size-4" aria-hidden="true" />}
          </a>
        ))}
      </nav>
      <div className="mt-auto space-y-3">
        <div className="rounded-xl border border-border p-3 text-body-sm">
          <div className="flex items-center justify-between">
            <span>Docker Engine</span>
            <span className={error ? "text-muted-foreground" : "text-foreground"}>
              {error ? t`ไม่พร้อมใช้งาน` : t`เชื่อมต่อแล้ว`}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-muted-foreground">
            <span>
              <Trans>การอัปเดต</Trans>
            </span>
            <span>
              <Trans>อัตโนมัติ</Trans>
            </span>
          </div>
        </div>
        <Button
          variant="secondary"
          className="w-full justify-start"
          onClick={() => {
            const next = !dark;
            setDark(next);
            document.documentElement.dataset.theme = next ? "dark" : "light";
            localStorage.setItem("resource-admin-theme", next ? "dark" : "light");
          }}
        >
          {dark ? <Sun /> : <Moon />}
          {dark ? t`เปลี่ยนเป็นธีมสว่าง` : t`เปลี่ยนเป็นธีมมืด`}
        </Button>
        <Button
          variant="ghost"
          className="w-full justify-start"
          onClick={async () => {
            try {
              await api("logout", {});
              signedOut();
            } catch {
              toast.error(t`ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้ง`);
            }
          }}
        >
          <LogOut />
          <Trans>ออกจากระบบ</Trans>
        </Button>
      </div>
    </>
  );

  return (
    <div className="admin-shell">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-background focus:p-4"
      >
        <Trans>ข้ามไปเนื้อหา</Trans>
      </a>
      <aside className="admin-sidebar hidden min-[1001px]:flex">{sidebarContent}</aside>
      <main id="main" className="min-w-0">
        <header className="admin-header">
          <div className="flex min-w-0 items-center gap-4">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger
                render={
                  <Button
                    variant="ghost"
                    size="xl"
                    className="hidden aspect-square p-0 max-[1000px]:inline-flex"
                    aria-label={t`เปิดเมนู`}
                  />
                }
              >
                <Menu aria-hidden="true" />
              </SheetTrigger>
              <SheetContent
                side="left"
                showCloseButton={false}
                aria-describedby={undefined}
                className="gap-0 bg-sidebar data-[side=left]:w-80 max-w-[85vw] data-[side=left]:h-dvh data-[side=left]:data-starting-style:-translate-x-full data-[side=left]:data-ending-style:-translate-x-full data-starting-style:opacity-100 data-ending-style:opacity-100 motion-reduce:transition-none"
              >
                <SheetTitle className="sr-only">
                  <Trans>เมนูผู้ดูแลระบบ</Trans>
                </SheetTitle>
                <SheetClose
                  render={
                    <Button
                      variant="ghost"
                      size="xl"
                      className="absolute top-3 right-2 z-10 aspect-square p-0"
                      aria-label={t`ปิดเมนู`}
                    />
                  }
                >
                  <X aria-hidden="true" />
                </SheetClose>
                <div className="admin-sidebar admin-drawer-sidebar">{sidebarContent}</div>
              </SheetContent>
            </Sheet>

            <div className="hidden size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card sm:flex">
              {view === "users" ? (
                <Users className="size-5" />
              ) : view === "password" ? (
                <KeyRound className="size-5" />
              ) : (
                <HardDrive className="size-5" />
              )}
            </div>
            <div>
              <p className="mb-1 text-label text-muted-foreground">
                {view === "password" || view === "users"
                  ? t`ศูนย์ผู้ดูแลระบบ / บัญชี`
                  : t`ศูนย์ผู้ดูแลระบบ / ทรัพยากร`}
              </p>
              <h1 className="text-heading2 font-semibold">
                {view === "users"
                  ? t`จัดการผู้ใช้งาน`
                  : view === "password"
                    ? t`เปลี่ยนรหัสผ่าน`
                    : view === "overview"
                      ? t`ภาพรวมทรัพยากร`
                      : t`จัดสรร RAM / CPU เครื่องรายตัว`}
              </h1>
            </div>
          </div>
          {view !== "users" && (
            <Badge variant="secondary" className="shrink-0">
              <Box className="size-3.5" />
              Docker
            </Badge>
          )}
        </header>
        <div className="admin-content">
          {view === "users" ? (
            <AdminUsersPage onSignedOut={signedOut} />
          ) : view === "password" ? (
            <AdminPasswordPage onSignedOut={signedOut} />
          ) : (
            <>
              {error && (
                <div role="alert" className="rounded-xl border border-border bg-card p-4">
                  {error}{" "}
                  <span className="text-muted-foreground">
                    <Trans>ข้อมูลเดิมอาจไม่เป็นปัจจุบัน</Trans>
                  </span>
                </div>
              )}
              <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                <Metric
                  label={t`RAM ทั้งหมดในพื้นที่นี้`}
                  value={snapshot ? gb(snapshot.capacity.memoryMb) : "—"}
                  detail={t`ขีดจำกัดสำหรับจัดสรร`}
                  Icon={HardDrive}
                />
                <Metric
                  label={t`RAM ที่จัดสรรแล้ว`}
                  value={snapshot ? gb(allocated.memoryMb) : "—"}
                  detail={
                    snapshot ? t`เหลือ ${gb(snapshot.capacity.memoryMb - allocated.memoryMb)}` : "—"
                  }
                  Icon={MemoryStick}
                />
                <Metric
                  label={t`CPU ที่จัดสรรแล้ว`}
                  value={snapshot ? `${allocated.cpus} / ${snapshot.capacity.cpus}` : "—"}
                  detail="vCPU"
                  Icon={Cpu}
                />
                <Metric
                  label={t`เครื่องที่เปิดใช้งาน`}
                  value={snapshot ? `${running} / ${resources.length}` : "—"}
                  detail={t`คอนเทนเนอร์`}
                  Icon={Activity}
                />
              </div>
              {view === "overview" ? (
                <Card className="p-5">
                  <SectionHeading as="h2" variant="heading">
                    <Trans>การจัดสรรตามแผนก</Trans>
                  </SectionHeading>
                  {spaces.length === 0 ? (
                    <Empty>
                      <EmptyTitle>
                        <Trans>ยังไม่มีทรัพยากร</Trans>
                      </EmptyTitle>
                      <EmptyDescription>
                        <Trans>เพิ่มเครื่องในหน้าจัดสรร RAM / CPU</Trans>
                      </EmptyDescription>
                    </Empty>
                  ) : (
                    <div className="divide-y divide-border">
                      {spaces.map((name) => {
                        const entries = resources.filter((resource) => resource.space === name);
                        const ram = entries.reduce((sum, r) => sum + r.memoryMb, 0);
                        return (
                          <div
                            key={name}
                            className="flex flex-wrap items-center justify-between gap-3 py-4"
                          >
                            <span className="font-medium">{name}</span>
                            <span className="text-muted-foreground">
                              {t`${entries.length} เครื่อง`} · {gb(ram)} ·{" "}
                              {entries.reduce((sum, r) => sum + r.cpus, 0)} vCPU
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              ) : (
                <Card className="gap-0 p-0">
                  <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                    <div>
                      <SectionHeading as="h2" variant="heading">
                        <Trans>เครื่องทั้งหมด</Trans>
                      </SectionHeading>
                      <p className="mt-1 text-body-sm text-muted-foreground">{t`${resources.length} เครื่องในพื้นที่นี้`}</p>
                    </div>
                    <div className="flex gap-2">
                      <Button variant="secondary" disabled={loading} onClick={load}>
                        <RefreshCw
                          className={loading ? "animate-spin motion-reduce:animate-none" : ""}
                        />
                        <Trans>รีเฟรช</Trans>
                      </Button>
                      <Button disabled={!snapshot || !!error} onClick={() => setEditor("new")}>
                        <Plus />
                        <Trans>เพิ่มเครื่อง</Trans>
                      </Button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-end gap-3 border-y border-border bg-muted/30 px-5 py-4">
                    <Field className="min-w-48 flex-1">
                      <FieldLabel htmlFor="resource-search">
                        <Trans>ค้นหาเครื่องหรือแผนก</Trans>
                      </FieldLabel>
                      <div className="relative">
                        <Search
                          aria-hidden="true"
                          className="pointer-events-none absolute top-2 left-3 size-4 text-muted-foreground"
                        />
                        <Input
                          id="resource-search"
                          className="pl-9"
                          value={search}
                          onChange={(event) => setSearch(event.target.value)}
                          placeholder={t`พิมพ์เพื่อค้นหา…`}
                        />
                      </div>
                    </Field>
                    <Field className="w-full sm:w-48">
                      <FieldLabel htmlFor="space-filter">
                        <Trans>แผนก</Trans>
                      </FieldLabel>
                      <OptionSelect
                        id="space-filter"
                        value={space}
                        options={[
                          { value: "all", label: t`ทุกแผนก` },
                          ...spaces.map((name) => ({ value: name, label: name })),
                        ]}
                        onValueChange={setSpace}
                      />
                    </Field>
                  </div>
                  {filtered.length ? (
                    <div className="resource-table-wrap">
                      <table className="resource-table">
                        <thead>
                          <tr>
                            <th>
                              <Trans>เครื่อง / แผนก</Trans>
                            </th>
                            <th>
                              <Trans>สถานะ</Trans>
                            </th>
                            <th>
                              <Trans>RAM ที่จัดสรร</Trans>
                            </th>
                            <th>CPU</th>
                            <th className="text-right">
                              <Trans>จัดการ</Trans>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map((resource) => (
                            <tr key={resource.id}>
                              <td data-label={t`เครื่อง / แผนก`}>
                                <div className="flex items-center gap-3">
                                  <div className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-muted/50">
                                    <Box className="size-4 text-muted-foreground" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="break-words font-medium">{resource.name}</p>
                                    <p className="mt-1 break-words text-body-sm text-muted-foreground">
                                      {resource.space}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td data-label={t`สถานะ`}>
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-body-sm ${resource.state === "running" ? "bg-success/10 text-foreground [&_svg]:text-success" : "bg-muted text-muted-foreground"}`}
                                >
                                  {resource.state === "running" ? (
                                    <Check className="size-3.5" />
                                  ) : (
                                    <Pause className="size-3.5" />
                                  )}
                                  {resource.state === "running" ? t`ทำงานอยู่` : t`หยุดอยู่`}
                                </span>
                              </td>
                              <td data-label={t`RAM ที่จัดสรร`}>
                                <span className="font-medium tabular-nums">
                                  {gb(resource.memoryMb)}
                                </span>
                                <p className="mt-1 text-body-sm text-muted-foreground">
                                  {resource.memoryMb.toLocaleString()} MB
                                </p>
                              </td>
                              <td data-label="CPU">
                                <span className="inline-flex items-center gap-2 tabular-nums">
                                  <Cpu className="size-4 text-muted-foreground" />
                                  {resource.cpus} vCPU
                                </span>
                              </td>
                              <td data-label={t`จัดการ`}>
                                <div className="flex justify-end gap-2">
                                  <Button
                                    variant="secondary"
                                    disabled={!!pending || !!error}
                                    onClick={() => setEditor(resource)}
                                    aria-label={t`แก้ไข ${resource.name}`}
                                  >
                                    <Settings2 />
                                    <Trans>แก้ไข</Trans>
                                  </Button>
                                  <Button
                                    variant="secondary"
                                    disabled={!!pending || !!error}
                                    aria-label={
                                      resource.state === "running"
                                        ? t`หยุด ${resource.name}`
                                        : t`เปิด ${resource.name}`
                                    }
                                    onClick={() =>
                                      mutate(resource.state === "running" ? "stop" : "start", {
                                        id: resource.id,
                                      })
                                    }
                                  >
                                    {resource.state === "running" ? <Pause /> : <Play />}
                                    {resource.state === "running" ? t`หยุด` : t`เปิด`}
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Empty className="min-h-80">
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <Box />
                        </EmptyMedia>
                        <EmptyTitle>
                          {resources.length ? t`ไม่พบเครื่องที่ค้นหา` : t`เริ่มต้นด้วยเครื่องแรก`}
                        </EmptyTitle>
                        <EmptyDescription>
                          {resources.length
                            ? t`ลองเปลี่ยนคำค้นหาหรือแผนก`
                            : t`เพิ่มคอนเทนเนอร์และกำหนด RAM / CPU สำหรับแผนกของคุณ`}
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  )}
                  <div className="flex flex-wrap justify-between gap-2 border-t border-border px-5 py-3 text-body-sm text-muted-foreground">
                    <span>{t`แสดง ${filtered.length} จาก ${resources.length} เครื่อง`}</span>
                    <span>
                      <Trans>ปรับทรัพยากรได้ขณะเครื่องทำงาน</Trans>
                    </span>
                  </div>
                </Card>
              )}
              <p className="text-body-sm text-muted-foreground">
                <Trans>
                  เครื่องในหน้านี้เป็นคอนเทนเนอร์ Docker สำหรับจัดสรรทรัพยากร ไม่ใช่เครื่องเสมือนเต็มระบบ
                </Trans>
              </p>
            </>
          )}
        </div>
      </main>
      {editor && (
        <ResourceEditor
          target={editor}
          pending={!!pending}
          onClose={() => setEditor(null)}
          onSave={mutate}
        />
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  Icon,
}: {
  label: string;
  value: string;
  detail: string;
  Icon: typeof Cpu;
}) {
  return (
    <Card className="gap-3 p-5">
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <span>{label}</span>
        <Icon className="size-5 shrink-0" strokeWidth={1.75} />
      </div>
      <p className="text-heading1 font-semibold tabular-nums">{value}</p>
      <p className="text-body-sm text-muted-foreground">{detail}</p>
    </Card>
  );
}

function ResourceEditor({
  target,
  pending,
  onClose,
  onSave,
}: {
  target: Exclude<Editor, null>;
  pending: boolean;
  onClose: () => void;
  onSave: (action: string, body: unknown) => Promise<boolean>;
}) {
  const { t } = useLingui();
  const existing = target === "new" ? null : target;
  const [requestId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(existing?.name ?? "");
  const [space, setSpace] = useState(existing?.space ?? "");
  const [memory, setMemory] = useState(existing?.memoryMb ?? 1024);
  const [cpus, setCpus] = useState(String(existing?.cpus ?? 1));
  const [confirm, setConfirm] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{existing ? t`แก้ไขทรัพยากร: ${existing.name}` : t`เพิ่มเครื่อง`}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (
              await onSave(existing ? "resize" : "create", {
                id: existing?.id,
                requestId,
                name,
                space,
                memoryMb: memory,
                cpus: Number(cpus),
              })
            )
              onClose();
          }}
        >
          <FieldGroup>
            {!existing && (
              <>
                <Field>
                  <FieldLabel htmlFor="machine-name">
                    <Trans>ชื่อเครื่อง</Trans>
                  </FieldLabel>
                  <Input
                    id="machine-name"
                    required
                    maxLength={64}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    autoComplete="off"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="machine-space">
                    <Trans>แผนก</Trans>
                  </FieldLabel>
                  <Input
                    id="machine-space"
                    required
                    maxLength={64}
                    value={space}
                    onChange={(event) => setSpace(event.target.value)}
                  />
                </Field>
              </>
            )}
            <Field>
              <FieldLabel htmlFor="machine-memory">
                <Trans>RAM (MB)</Trans>
              </FieldLabel>
              <fieldset className="flex flex-wrap gap-2" aria-label={t`RAM สำเร็จรูป`}>
                {[1024, 2048, 4096, 8192].map((value) => (
                  <Button
                    key={value}
                    type="button"
                    variant="secondary"
                    aria-pressed={memory === value}
                    onClick={() => setMemory(value)}
                    className="aria-pressed:ring-2 aria-pressed:ring-ring"
                  >
                    {gb(value)}
                  </Button>
                ))}
              </fieldset>
              <Input
                id="machine-memory"
                type="number"
                min={256}
                max={65536}
                step={256}
                required
                value={memory}
                onChange={(event) => setMemory(Number(event.target.value))}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="machine-cpu">CPU (vCPU)</FieldLabel>
              <OptionSelect
                id="machine-cpu"
                value={cpus}
                onValueChange={setCpus}
                options={[...new Set(["0.25", "0.5", "1", "2", "4", "8", "16", cpus])].map(
                  (value) => ({ value, label: `${value} vCPU` }),
                )}
              />
            </Field>
            {existing && (
              <Button
                type="button"
                variant="destructive-secondary"
                disabled={pending || existing.state === "running"}
                onClick={() => setConfirm(true)}
              >
                <Trash2 />
                {existing.state === "running" ? t`หยุดเครื่องก่อนลบ` : t`ลบเครื่อง`}
              </Button>
            )}
          </FieldGroup>
          <DialogFooter className="mt-6">
            <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>
              <Trans>ยกเลิก</Trans>
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <LoaderCircle className="animate-spin motion-reduce:animate-none" />}
              {pending ? t`กำลังบันทึก…` : existing ? t`บันทึก` : t`สร้างเครื่อง`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t`ลบเครื่อง ${name}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              <Trans>ข้อมูลในเครื่องจะถูกลบถาวร</Trans>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>
              <Trans>ยกเลิก</Trans>
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={async () => {
                if (await onSave("remove", { id: existing?.id })) onClose();
              }}
            >
              <Trash2 />
              <Trans>ลบเครื่อง</Trans>
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}

function AdminLoginPage({ onLogin }: { onLogin: () => Promise<void> }) {
  const { t } = useLingui();
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <main className="grid min-h-screen place-items-center bg-muted/30 p-6">
      <Card className="w-full max-w-sm gap-6 p-8">
        <ShieldCheck className="size-10" />
        <div>
          <h1 className="text-heading2 font-semibold">Rakazo Admin</h1>
          <p className="mt-2 text-muted-foreground">
            <Trans>เข้าสู่ระบบจัดการทรัพยากร</Trans>
          </p>
        </div>
        <form
          className="space-y-5"
          onSubmit={async (event) => {
            event.preventDefault();
            setPending(true);
            setError("");
            try {
              await api("login", { password });
              setPassword("");
              await onLogin();
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : t`เข้าสู่ระบบไม่สำเร็จ`);
            } finally {
              setPending(false);
            }
          }}
        >
          <Field>
            <FieldLabel htmlFor="admin-password">
              <Trans>รหัสผ่านผู้ดูแล</Trans>
            </FieldLabel>
            <Input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? "login-error" : undefined}
            />
            {error && <FieldError id="login-error">{error}</FieldError>}
          </Field>
          <Button className="w-full" type="submit" disabled={pending}>
            {pending && <LoaderCircle className="animate-spin motion-reduce:animate-none" />}
            {pending ? t`กำลังเข้าสู่ระบบ…` : t`เข้าสู่ระบบ`}
          </Button>
        </form>
      </Card>
    </main>
  );
}
