import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

import { onMediaPublished } from "./media-published";
import { fakeDb, resetFakeState } from "./test-support";

async function eventFor(id: string) {
  const after = await fakeDb.ref(`media/${id}`).get();
  return { data: { after }, params: { id } } as never;
}

async function writeMedia(id: string, value: Record<string, unknown> | null) {
  await fakeDb.ref(`media/${id}`).set(value);
}

const record = {
  id: "m1",
  title: "Published",
  published: true,
  isHidden: false,
};

describe("onMediaPublished", () => {
  beforeEach(() => {
    resetFakeState();
  });

  it("mirrors a published, visible record into the public index", async () => {
    await writeMedia("m1", record);

    await onMediaPublished.run(await eventFor("m1"));

    expect(fakeDb.read("publishedMedia/m1")).toMatchObject(record);
  });

  it("removes the mirror when the record is unpublished", async () => {
    await writeMedia("m1", record);
    await onMediaPublished.run(await eventFor("m1"));

    await writeMedia("m1", { ...record, published: false });
    await onMediaPublished.run(await eventFor("m1"));

    expect(fakeDb.read("publishedMedia/m1")).toBeNull();
  });

  it("removes the mirror when the record is hidden", async () => {
    await writeMedia("m1", record);
    await onMediaPublished.run(await eventFor("m1"));

    await writeMedia("m1", { ...record, isHidden: true });
    await onMediaPublished.run(await eventFor("m1"));

    expect(fakeDb.read("publishedMedia/m1")).toBeNull();
  });

  it("removes the mirror when the record is deleted", async () => {
    await writeMedia("m1", record);
    await onMediaPublished.run(await eventFor("m1"));

    await writeMedia("m1", null);
    await onMediaPublished.run(await eventFor("m1"));

    expect(fakeDb.read("publishedMedia/m1")).toBeNull();
  });
});
