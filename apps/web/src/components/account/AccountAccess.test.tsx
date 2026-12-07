// @vitest-environment jsdom
import type { AccountSecurity } from "@rakazo/contracts";
import type { ComponentProps, ReactNode } from "react";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchAccountSecurity } from "../../lib/auth/account-security";
import { authClient } from "../../lib/auth/auth";
import { runSsoFlow } from "../../lib/auth/sso-flow";
import { createQueryRoot as createRoot } from "../../lib/query/query-root.test-support";
import { AccountAccess, LinkSsoRow } from "./AccountAccess";

vi.mock("@rakazo/ui-web", () => ({
  Button: ({ variant: _variant, ...props }: ComponentProps<"button"> & { variant?: string }) => (
    <button {...props} />
  ),
  Input: (props: ComponentProps<"input">) => <input {...props} />,
  Field: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  FieldLabel: ({ htmlFor, children, ...props }: ComponentProps<"label">) => (
    <label htmlFor={htmlFor} {...props}>
      {children}
    </label>
  ),
}));
vi.mock("../../lib/auth/account-security", () => ({
  fetchAccountSecurity: vi.fn(),
  requestAccountDeletionCode: vi.fn(),
}));
vi.mock("../../lib/auth/auth", () => ({
  authClient: { linkSocial: vi.fn(), signIn: { social: vi.fn() }, deleteUser: vi.fn() },
}));
vi.mock("../../lib/auth/sso-flow", () => ({
  runSsoFlow: vi.fn(async (begin) => begin(true, (url: string) => `popup:${url}`)),
}));
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const security: AccountSecurity = {
  hasPassword: false,
  freshOidcAuth: false,
  ssoLinked: true,
  emailDeletion: false,
  sso: { name: "SSO" },
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchAccountSecurity).mockResolvedValue(security);
  vi.mocked(authClient.linkSocial).mockResolvedValue({
    data: { url: "https://identity.example.test/authorize", redirect: true },
    error: null,
  });
  vi.mocked(authClient.signIn.social).mockResolvedValue({
    data: { url: "https://identity.example.test/authorize", redirect: true },
    error: null,
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});
async function render() {
  await act(async () =>
    root.render(
      <>
        <LinkSsoRow />
        <AccountAccess />
      </>,
    ),
  );
}
async function click(label: string) {
  const button = Array.from(host.querySelectorAll("button")).find(
    (button) => button.textContent === label,
  );
  expect(button).toBeDefined();
  await act(async () => button!.click());
}
it("uses the shared desktop flow for linking", async () => {
  await render();
  await click("Link SSO");
  const failed = `${window.location.origin}${window.location.pathname}?sso-link=oidc`;
  expect(runSsoFlow).toHaveBeenCalledWith(expect.any(Function), [window.location.href, failed]);
  expect(authClient.linkSocial).toHaveBeenCalledWith(
    expect.objectContaining({
      provider: "oidc",
      disableRedirect: true,
      callbackURL: `popup:${window.location.href}`,
      errorCallbackURL: `popup:${failed}`,
    }),
  );
});
it("shows a failed link's redirect error on the SSO row, not under Delete account", async () => {
  window.history.replaceState(null, "", "/?sso-link=1&error=account_not_linked");
  try {
    await render();
    const alerts = host.querySelectorAll('[role="alert"]');
    expect(alerts).toHaveLength(1);
    expect(host.firstElementChild?.contains(alerts[0]!)).toBe(true);
  } finally {
    window.history.replaceState(null, "", "/");
  }
});
it("keeps account deletion visible but disabled", async () => {
  await render();
  const button = host.querySelector<HTMLButtonElement>('[data-testid="delete-account"]')!;
  expect(button.disabled).toBe(true);
  await act(async () => button.click());
  expect(host.querySelector('input[type="password"]')).toBeNull();
  expect(authClient.deleteUser).not.toHaveBeenCalled();
});

it("keeps account SSO linking available for retry", async () => {
  vi.mocked(runSsoFlow).mockReturnValue(new Promise(() => undefined));
  await render();
  await click("Link SSO");
  await click("Link SSO");
  expect(runSsoFlow).toHaveBeenCalledTimes(2);
});

it("links the selected dedicated provider through the authenticated desktop flow", async () => {
  vi.mocked(runSsoFlow).mockImplementation(async (begin) => begin(true, (url) => `popup:${url}`));
  await act(async () => root.render(<LinkSsoRow provider={{ id: "google", name: "Google" }} />));
  await click("Link Google");
  expect(authClient.linkSocial).toHaveBeenCalledWith(
    expect.objectContaining({ provider: "google", disableRedirect: true }),
  );
});

it("shows a provider return error only on the row that started linking", async () => {
  window.history.replaceState(null, "", "/?sso-link=google&error=account_not_linked");
  await act(async () =>
    root.render(
      <>
        <LinkSsoRow />
        <LinkSsoRow provider={{ id: "google", name: "Google" }} />
        <LinkSsoRow provider={{ id: "apple", name: "Apple" }} />
      </>,
    ),
  );
  expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(host.querySelector('[role="alert"]')?.parentElement?.textContent).toContain("Google");
});

it("refreshes authenticated linked-account state after a successful provider link", async () => {
  window.history.replaceState(null, "", "/");
  const onSecurity = vi.fn();
  const linked = { ...security, linkedProviderIds: ["google"] };
  vi.mocked(fetchAccountSecurity).mockResolvedValue(linked);
  await act(async () =>
    root.render(<LinkSsoRow provider={{ id: "google", name: "Google" }} onSecurity={onSecurity} />),
  );
  await click("Link Google");
  expect(onSecurity).toHaveBeenCalledWith(linked);
});

it("preserves a configured organization label when linking", async () => {
  await act(async () =>
    root.render(<LinkSsoRow provider={{ id: "oidc", name: "Company Login" }} />),
  );
  await click("Link Company Login");
  expect(authClient.linkSocial).toHaveBeenCalledWith(expect.objectContaining({ provider: "oidc" }));
});
