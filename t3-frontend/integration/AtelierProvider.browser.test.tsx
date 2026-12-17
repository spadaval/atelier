import { afterEach, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import "~/index.css";
import { preferenceKey } from "../preferences";
import { AtelierEntry, AtelierProvider } from "./AtelierProvider";

vi.mock("~/state/entities", () => ({ useThreadProjection: () => null }));
vi.mock("../views/Workspace", () => ({ Workspace: () => null }));
vi.mock("./host", () => ({
  useProjectContext: () => ({
    ref: null,
    project: { key: "env:1", title: "Example", identity: "org/example" },
  }),
  useChildren: () => [],
  findThread: vi.fn(),
}));

afterEach(() => {
  localStorage.removeItem(preferenceKey);
  vi.unstubAllGlobals();
});

it("connects through the sidebar, reports partial results and keeps settings after Escape", async () => {
  localStorage.removeItem(preferenceKey);
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    expect(init).toMatchObject({
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    if (url.startsWith("https://down.test/"))
      return Response.json({ error: "maintenance" }, { status: 503 });
    if (url === "https://desk.test/api/repos")
      return Response.json({ repos: [{ name: "example", identity: "org/example" }] });
    if (url === "https://desk.test/api/inbox")
      return Response.json({
        repos: [{ needs_human: [{ items: [{}] }], threads: [{}], proposed: [] }],
      });
    throw new Error("Unexpected request " + url);
  });
  vi.stubGlobal("fetch", fetcher);
  await using screen = await render(
    <AtelierProvider>
      <AtelierEntry />
    </AtelierProvider>,
  );
  await screen.getByRole("button", { name: /Atelier.*Set up/ }).click();
  const input = page.getByRole("textbox", { name: "Desk origins" });
  await input.fill("https://desk.test/subpath");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect.element(page.getByText(/Save failed/)).toBeVisible();
  expect(fetcher).not.toHaveBeenCalled();
  await input.fill("https://desk.test\nhttps://down.test");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect.element(page.getByRole("button", { name: /Inbox.*2 waiting/ })).toBeVisible();
  await expect.element(page.getByText(/HTTP 503 maintenance/)).toBeVisible();
  await expect.element(page.getByRole("button", { name: /example.*Current/ })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: /Atelier.*Check Desk/ })).toBeVisible();
  expect(JSON.parse(localStorage.getItem(preferenceKey)!).urls).toEqual([
    "https://desk.test",
    "https://down.test",
  ]);
});
