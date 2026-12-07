import { Trans, useLingui } from "@lingui/react/macro";
import {
  Button,
  Card,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
} from "@rakazo/ui-web";
import { toast } from "@rakazo/ui-web/components/ui/sonner";
import { LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../api.js";

type PasswordField = "currentPassword" | "newPassword" | "confirmation";
const errorFields: Record<string, PasswordField> = {
  CURRENT_PASSWORD_INVALID: "currentPassword",
  NEW_PASSWORD_INVALID: "newPassword",
  PASSWORD_CONFIRMATION_MISMATCH: "confirmation",
};

export function AdminPasswordPage({ onSignedOut }: { onSignedOut: () => void }) {
  const { t } = useLingui();
  const [values, setValues] = useState({ currentPassword: "", newPassword: "", confirmation: "" });
  const [errors, setErrors] = useState<Partial<Record<PasswordField, string>>>({});
  const [pending, setPending] = useState(false);
  const currentRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const confirmationRef = useRef<HTMLInputElement>(null);
  const refs = { currentPassword: currentRef, newPassword: newRef, confirmation: confirmationRef };
  useEffect(() => {
    if (pending) return;
    if (errors.currentPassword) currentRef.current?.focus();
    else if (errors.newPassword) newRef.current?.focus();
    else if (errors.confirmation) confirmationRef.current?.focus();
  }, [errors, pending]);
  const fields: { key: PasswordField; label: string; autoComplete: string }[] = [
    { key: "currentPassword", label: t`รหัสผ่านเดิม`, autoComplete: "current-password" },
    { key: "newPassword", label: t`รหัสผ่านใหม่`, autoComplete: "new-password" },
    { key: "confirmation", label: t`ยืนยันรหัสผ่านใหม่`, autoComplete: "new-password" },
  ];

  return (
    <Card className="w-full max-w-md p-6">
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setErrors({});
          if (values.newPassword !== values.confirmation) {
            setErrors({ confirmation: t`รหัสผ่านใหม่ไม่ตรงกัน` });
            return;
          }
          setPending(true);
          try {
            await api("password", values);
            setValues({ currentPassword: "", newPassword: "", confirmation: "" });
            toast.success(t`เปลี่ยนรหัสผ่านแล้ว กรุณาเข้าสู่ระบบอีกครั้ง`);
            onSignedOut();
          } catch (cause) {
            if (cause instanceof ApiError && cause.status === 401) {
              toast.error(t`กรุณาเข้าสู่ระบบอีกครั้ง`);
              onSignedOut();
              return;
            }
            const field =
              cause instanceof ApiError && cause.code ? errorFields[cause.code] : undefined;
            if (field && cause instanceof Error) {
              setErrors({ [field]: cause.message });
            } else {
              toast.error(
                cause instanceof Error ? cause.message : t`เปลี่ยนรหัสผ่านไม่สำเร็จ กรุณาลองอีกครั้ง`,
              );
            }
          } finally {
            setPending(false);
          }
        }}
      >
        <FieldGroup>
          {fields.map(({ key, label, autoComplete }) => (
            <Field key={key}>
              <FieldLabel htmlFor={key}>{label}</FieldLabel>
              <Input
                id={key}
                ref={refs[key]}
                type="password"
                size="xl"
                autoComplete={autoComplete}
                required
                minLength={key === "currentPassword" ? undefined : 16}
                maxLength={256}
                disabled={pending}
                value={values[key]}
                aria-invalid={!!errors[key]}
                aria-describedby={
                  [
                    key === "newPassword" ? "password-length" : "",
                    errors[key] ? `${key}-error` : "",
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                onChange={(event) => {
                  setValues({ ...values, [key]: event.target.value });
                  setErrors({ ...errors, [key]: undefined });
                }}
              />
              {key === "newPassword" && (
                <FieldDescription id="password-length">
                  <Trans>16–256 ตัวอักษร</Trans>
                </FieldDescription>
              )}
              {errors[key] && <FieldError id={`${key}-error`}>{errors[key]}</FieldError>}
            </Field>
          ))}
          <p className="text-body-sm text-muted-foreground">
            <Trans>หลังเปลี่ยนรหัสผ่าน ทุกอุปกรณ์จะต้องเข้าสู่ระบบอีกครั้ง</Trans>
          </p>
          <Button type="submit" size="xl" disabled={pending}>
            {pending && <LoaderCircle className="animate-spin motion-reduce:animate-none" />}
            {pending ? t`กำลังบันทึก…` : t`เปลี่ยนรหัสผ่าน`}
          </Button>
        </FieldGroup>
      </form>
    </Card>
  );
}
