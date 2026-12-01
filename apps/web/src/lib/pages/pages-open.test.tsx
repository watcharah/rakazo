// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { usePagesForChat } from "./pages";

vi.mock("@lingui/react/macro", () => ({ useLingui: () => ({ t: String.raw }) }));
vi.mock("../query/query", () => ({
  useSpaceQueries: () => ({ pages: { get: { queryKey: () => ["page"] } } }),
}));

afterEach(() => vi.unstubAllGlobals());

function OpenButtons({ open }: { open: (pageId: string) => void }) {
  const pages = usePagesForChat(open);
  const location = useLocation();
  return (
    <>
      <button type="button" onClick={() => pages.open("page-a")}>
        Open
      </button>
      <button type="button" onClick={() => pages.open("page-a", { share: true })}>
        Share
      </button>
      <output>{location.search}</output>
    </>
  );
}

async function mount() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const open = vi.fn();
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/app/bot-a"]}>
          <OpenButtons open={open} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  return {
    host,
    open,
    close: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

it("opens a saved page in the supplied panel without opening the full-screen route", async () => {
  const app = await mount();
  try {
    await act(async () => app.host.querySelector("button")?.click());
    expect(app.open).toHaveBeenCalledExactlyOnceWith("page-a");
    expect(app.host.querySelector("output")?.textContent).toBe("");
  } finally {
    app.close();
  }
});

it("keeps an explicit Share request on the reader that opens its sharing controls", async () => {
  const app = await mount();
  try {
    await act(async () => app.host.querySelectorAll("button")[1]?.click());
    expect(app.open).not.toHaveBeenCalled();
    expect(app.host.querySelector("output")?.textContent).toBe("?page=page-a");
  } finally {
    app.close();
  }
});
