import { Trans, useLingui } from "@lingui/react/macro";
import type { DeploymentUser, DeploymentUserList } from "@rakazo/contracts";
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
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
} from "@rakazo/ui-web";
import { toast } from "@rakazo/ui-web/components/ui/sonner";
import {
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../api.js";

export function AdminUsersPage({ onSignedOut }: { onSignedOut: () => void }) {
  const { t } = useLingui();
  const [data, setData] = useState<DeploymentUserList | null>(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<DeploymentUser | "new" | null>(null);
  const sequence = useRef(0);

  async function load() {
    const current = ++sequence.current;
    setLoading(true);
    try {
      const value = await api<DeploymentUserList>(
        `users?${new URLSearchParams({ q: query, page: String(page) })}`,
      );
      if (sequence.current !== current) return;
      setData(value);
      setError("");
    } catch (cause) {
      if (sequence.current !== current) return;
      if (cause instanceof ApiError && cause.status === 401) onSignedOut();
      else setError(cause instanceof Error ? cause.message : t`โหลดผู้ใช้งานไม่สำเร็จ`);
    } finally {
      if (sequence.current === current) setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const events = new EventSource("/admin/api/notifications/subscribe");
    events.addEventListener("users", load);
    const catchUp = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener("focus", catchUp);
    document.addEventListener("visibilitychange", catchUp);
    return () => {
      sequence.current++;
      events.close();
      window.removeEventListener("focus", catchUp);
      document.removeEventListener("visibilitychange", catchUp);
    };
  }, [query, page]);

  return (
    <>
      <Card className="gap-0 overflow-hidden" aria-busy={loading}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
          <p className="text-body-sm text-muted-foreground" aria-live="polite">
            {data ? t`${data.total} ผู้ใช้งาน` : t`ผู้ใช้งาน Rakazo`}
          </p>
          <Button disabled={!data?.passwordAuth} onClick={() => setSelected("new")}>
            <Plus />
            <Trans>เพิ่มผู้ใช้งาน</Trans>
          </Button>
        </div>
        <form
          className="flex items-end gap-3 border-b border-border p-5"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setQuery(search.trim());
            if (page === 1 && query === search.trim()) void load();
          }}
        >
          <Field className="min-w-0 flex-1">
            <FieldLabel htmlFor="user-search">
              <Trans>ค้นหาชื่อหรืออีเมล</Trans>
            </FieldLabel>
            <Input
              size="xl"
              id="user-search"
              type="search"
              value={search}
              maxLength={254}
              onChange={(event) => setSearch(event.target.value)}
            />
          </Field>
          <Button type="submit" size="xl" variant="secondary" aria-label={t`ค้นหาผู้ใช้งาน`}>
            <Search />
          </Button>
        </form>
        {error ? (
          <div role="alert" className="space-y-3 p-5">
            <p>{error}</p>
            <Button variant="secondary" onClick={load} disabled={loading}>
              <Trans>ลองอีกครั้ง</Trans>
            </Button>
          </div>
        ) : !data ? (
          <div role="status" className="flex items-center justify-center gap-3 p-10">
            <LoaderCircle className="size-5 animate-spin motion-reduce:animate-none" />
            <Trans>กำลังโหลดผู้ใช้งาน…</Trans>
          </div>
        ) : data.users.length ? (
          <ul className="divide-y divide-border">
            {data.users.map((user) => (
              <li key={user.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-4 px-5 py-5 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2"
                  onClick={() => setSelected(user)}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="break-words font-medium">{user.name}</p>
                      <Badge variant="secondary" className="shrink-0">
                        {user.active ? t`ใช้งานอยู่` : t`ปิดใช้งาน`}
                      </Badge>
                    </div>
                    <p className="break-all text-body-sm text-muted-foreground">{user.email}</p>
                  </div>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Users />
              </EmptyMedia>
              <EmptyTitle>{query ? t`ไม่พบผู้ใช้งานที่ค้นหา` : t`ยังไม่มีผู้ใช้งาน`}</EmptyTitle>
              <EmptyDescription>
                {query ? t`ลองค้นหาด้วยชื่อหรืออีเมลอื่น` : t`เพิ่มบัญชีสำหรับเข้าสู่ระบบ Rakazo`}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {data && !error && data.total > data.pageSize && (
          <div className="flex items-center justify-between gap-3 border-t border-border p-5">
            <Button
              variant="secondary"
              disabled={loading || page === 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft />
              <Trans>ก่อนหน้า</Trans>
            </Button>
            <span className="text-body-sm text-muted-foreground">{t`หน้า ${page} จาก ${Math.ceil(data.total / data.pageSize)}`}</span>
            <Button
              variant="secondary"
              disabled={loading || page * data.pageSize >= data.total}
              onClick={() => setPage(page + 1)}
            >
              <Trans>ถัดไป</Trans>
              <ChevronRight />
            </Button>
          </div>
        )}
      </Card>
      {selected && (
        <UserDetails
          key={selected === "new" ? "new" : selected.id}
          user={selected}
          passwordAuth={data?.passwordAuth ?? false}
          onClose={() => setSelected(null)}
          onSignedOut={onSignedOut}
          onSaved={async () => {
            setSelected(null);
            if (page > 1) setPage(1);
            else await load();
          }}
        />
      )}
    </>
  );
}

function UserDetails({
  user,
  passwordAuth,
  onClose,
  onSaved,
  onSignedOut,
}: {
  user: DeploymentUser | "new";
  passwordAuth: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onSignedOut: () => void;
}) {
  const { t } = useLingui();
  const existing = user === "new" ? null : user;
  const [editing, setEditing] = useState(!existing);
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(existing?.name ?? "");
  const [email, setEmail] = useState(existing?.email ?? "");
  const [password, setPassword] = useState("");

  async function mutate(action: "create" | "update" | "remove", body: unknown) {
    setPending(true);
    try {
      await api(`users/${action}`, body);
      setPassword("");
      setConfirm(false);
      toast.success(action === "remove" ? t`ลบผู้ใช้งานแล้ว` : t`บันทึกผู้ใช้งานแล้ว`);
      await onSaved();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onSignedOut();
      toast.error(cause instanceof Error ? cause.message : t`ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง`);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>
            {!existing ? t`เพิ่มผู้ใช้งาน` : editing ? t`แก้ไขผู้ใช้งาน` : existing.name}
          </DialogTitle>
        </DialogHeader>
        {editing ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void mutate(existing ? "update" : "create", {
                ...(existing ? { id: existing.id } : { requestId }),
                name: name.trim(),
                email: email.trim(),
                ...(!existing || password ? { password } : {}),
              });
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="user-name">
                  <Trans>ชื่อผู้ใช้งาน</Trans>
                </FieldLabel>
                <Input
                  size="xl"
                  id="user-name"
                  required
                  maxLength={100}
                  autoComplete="off"
                  disabled={pending}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="user-email">
                  <Trans>อีเมลสำหรับเข้าสู่ระบบ</Trans>
                </FieldLabel>
                <Input
                  size="xl"
                  id="user-email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="off"
                  disabled={pending}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </Field>
              {passwordAuth && (
                <Field>
                  <FieldLabel htmlFor="user-password">
                    {existing ? t`รหัสผ่านใหม่ (ถ้าต้องการเปลี่ยน)` : t`รหัสผ่าน`}
                  </FieldLabel>
                  <Input
                    size="xl"
                    id="user-password"
                    type="password"
                    autoComplete="new-password"
                    required={!existing}
                    minLength={16}
                    maxLength={256}
                    aria-describedby="user-password-help"
                    disabled={pending}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <FieldDescription id="user-password-help">
                    <Trans>16–256 ตัวอักษร</Trans>
                  </FieldDescription>
                </Field>
              )}
              {existing && (
                <p className="text-body-sm text-muted-foreground">
                  <Trans>เมื่อเปลี่ยนอีเมลหรือรหัสผ่าน ผู้ใช้จะต้องเข้าสู่ระบบอีกครั้ง</Trans>
                </p>
              )}
            </FieldGroup>
            <DialogFooter className="mt-6">
              <Button
                type="button"
                variant="secondary"
                disabled={pending}
                onClick={() => {
                  setPassword("");
                  if (existing) {
                    setName(existing.name);
                    setEmail(existing.email);
                    setEditing(false);
                  } else onClose();
                }}
              >
                <Trans>ยกเลิก</Trans>
              </Button>
              <Button type="submit" disabled={pending || !name.trim() || !email.trim()}>
                {pending && <LoaderCircle className="animate-spin motion-reduce:animate-none" />}
                {pending ? t`กำลังบันทึก…` : t`บันทึก`}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          existing && (
            <>
              <dl className="space-y-4">
                <Detail label={t`อีเมลสำหรับเข้าสู่ระบบ`} value={existing.email} />
                <Detail label={t`สถานะ`} value={existing.active ? t`ใช้งานอยู่` : t`ปิดใช้งาน`} />
                <Detail
                  label={t`การยืนยันอีเมล`}
                  value={existing.emailVerified ? t`ยืนยันแล้ว` : t`ยังไม่ยืนยัน`}
                />
                <Detail
                  label={t`รหัสผ่าน`}
                  value={existing.hasPassword ? t`ตั้งค่าแล้ว` : t`ยังไม่ได้ตั้งค่า`}
                />
                <Detail
                  label={t`วันที่สร้าง`}
                  value={new Date(existing.createdAt).toLocaleDateString("th", {
                    dateStyle: "medium",
                  })}
                />
              </dl>
              {existing.managed ? (
                <p className="text-body-sm text-muted-foreground">
                  <Trans>บัญชีนี้จัดการผ่านผู้ให้บริการยืนยันตัวตน</Trans>
                </p>
              ) : (
                <DialogFooter className="mt-4 sm:flex-row-reverse sm:justify-between">
                  <Button variant="secondary" onClick={() => setEditing(true)}>
                    <Pencil />
                    <Trans>แก้ไข</Trans>
                  </Button>
                  <Button
                    variant="destructive-secondary"
                    onClick={() => {
                      setConfirmation("");
                      setConfirm(true);
                    }}
                  >
                    <Trash2 />
                    <Trans>ลบผู้ใช้งาน</Trans>
                  </Button>
                </DialogFooter>
              )}
            </>
          )
        )}
        <AlertDialog
          open={confirm}
          onOpenChange={(open) => {
            if (!pending) setConfirm(open);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                <Trans>ลบผู้ใช้งานนี้?</Trans>
              </AlertDialogTitle>
              <AlertDialogDescription>
                <Trans>บัญชีและข้อมูลส่วนตัวของผู้ใช้นี้จะถูกลบถาวร และจะเข้าสู่ระบบไม่ได้อีก</Trans>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (existing && confirmation === existing.email)
                  void mutate("remove", { id: existing.id, confirmation });
              }}
            >
              <Field>
                <FieldLabel htmlFor="delete-user-confirmation">{t`พิมพ์ ${existing?.email ?? ""} เพื่อยืนยัน`}</FieldLabel>
                <Input
                  size="xl"
                  id="delete-user-confirmation"
                  type="email"
                  required
                  autoComplete="off"
                  disabled={pending}
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                />
              </Field>
              <AlertDialogFooter className="mt-5">
                <AlertDialogCancel disabled={pending}>
                  <Trans>ยกเลิก</Trans>
                </AlertDialogCancel>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={pending || confirmation !== existing?.email}
                >
                  {pending && <LoaderCircle className="animate-spin motion-reduce:animate-none" />}
                  {pending ? t`กำลังลบ…` : t`ลบผู้ใช้งานถาวร`}
                </Button>
              </AlertDialogFooter>
            </form>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="mb-1 text-label text-muted-foreground">{label}</dt>
      <dd className="break-all">{value}</dd>
    </div>
  );
}
