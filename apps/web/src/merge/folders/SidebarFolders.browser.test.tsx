import "../../index.css";

import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { SidebarProvider } from "~/components/ui/sidebar";
import { AppAtomRegistryProvider } from "~/rpc/atomRegistry";
import { render } from "../../../test/render";
import { SidebarFolderThreads } from "./SidebarFolders";
import { useFolderViews } from "./state";

const runFolderCommand = vi.hoisted(() => vi.fn(async () => ({ folderId: "new" })));

vi.mock("./state", async () => {
  const fixtures = await import("../workTasks/testFixtures");
  const logic = await import("./logic");
  const { FolderId, ThreadId } = await import("@t3tools/contracts");
  const folder = (id: string, title: string) => ({
    environmentId: fixtures.ENV,
    id: FolderId.make(id),
    title,
    createdAt: "2026-10-01T09:00:00.000Z",
    updatedAt: "2026-10-01T09:00:00.000Z",
  });
  const folders = [folder("parked", "Parked"), folder("later", "Later")];
  const filed = logic.filedThreadKeys(
    folders,
    new Map([
      [fixtures.ENV, [{ threadId: ThreadId.make("t1"), folderId: FolderId.make("parked") }]],
    ]),
  );
  const { makeThreadFixture } = await import("../../test-fixtures");
  // Full shells: Folders draw them with the upstream thread row.
  const shells = ["t1", "t2"].map((id) =>
    makeThreadFixture({
      environmentId: fixtures.ENV,
      id: ThreadId.make(id),
      projectId: fixtures.PROJECT,
      title: `Thread ${id}`,
    }),
  );
  const command = { label: "stub" };
  return {
    useFolderViews: (scopedProjectKeys: ReadonlySet<string> | null) =>
      logic.buildFolderViews({
        folders,
        filed,
        shells,
        scopedProjectKeys,
        delegatedUnderParent: new Set(),
      }),
    useFolderEnvironments: () => [fixtures.ENV],
    readFolderMenuItems: () => [],
    runFolderCommand,
    foldersEnvironment: { create: command, rename: command, delete: command, assign: command },
  };
});

const openMenu = vi.hoisted(() => vi.fn());
vi.mock("~/hooks/useThreadActionMenu", () => ({
  useThreadActionMenu: () => ({ openMenu, closeMenu: () => undefined }),
}));

vi.mock("~/state/environments", async (importOriginal) => {
  const fixtures = await import("../workTasks/testFixtures");
  return {
    ...(await importOriginal<typeof import("~/state/environments")>()),
    usePrimaryEnvironmentId: () => fixtures.ENV,
  };
});

function FolderByTitle({ title }: { title: string }) {
  const view = useFolderViews(null).find((entry) => entry.folder.title === title);
  return view ? <SidebarFolderThreads view={view} /> : null;
}

describe("SidebarFolderThreads", () => {
  it("lists the folder's threads and opens the full thread menu on one", async () => {
    localStorage.clear();
    await using _screen = await render(
      <AppAtomRegistryProvider>
        <SidebarProvider>
          <FolderByTitle title="Parked" />
        </SidebarProvider>
      </AppAtomRegistryProvider>,
    );
    await expect.element(page.getByRole("heading", { name: "Parked" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: /Thread t1/ })).toBeVisible();
    await expect.element(page.getByText("Thread t2")).not.toBeInTheDocument();
    await page.getByRole("button", { name: /Thread t1/ }).click({ button: "right" });
    expect(openMenu).toHaveBeenCalledOnce();
  });

  it("explains how to file threads in an empty folder", async () => {
    localStorage.clear();
    await using _screen = await render(
      <AppAtomRegistryProvider>
        <SidebarProvider>
          <FolderByTitle title="Later" />
        </SidebarProvider>
      </AppAtomRegistryProvider>,
    );
    await expect.element(page.getByText(/No threads here yet/)).toBeVisible();
  });
});
