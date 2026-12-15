import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

import { onMediaPublic } from "./media-public";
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
  title: "Public",
  isPublic: true,
  isHidden: false,
};

describe("onMediaPublic", () => {
  beforeEach(() => {
    resetFakeState();
  });

  it("mirrors a public, visible record into the public index", async () => {
    await writeMedia("m1", record);

    await onMediaPublic.run(await eventFor("m1"));

    expect(fakeDb.read("publicMedia/m1")).toMatchObject(record);
  });

  it("removes the mirror when the record is not public", async () => {
    await writeMedia("m1", record);
    await onMediaPublic.run(await eventFor("m1"));

    await writeMedia("m1", { ...record, isPublic: false });
    await onMediaPublic.run(await eventFor("m1"));

    expect(fakeDb.read("publicMedia/m1")).toBeNull();
  });

  it("removes the mirror when the record is hidden", async () => {
    await writeMedia("m1", record);
    await onMediaPublic.run(await eventFor("m1"));

    await writeMedia("m1", { ...record, isHidden: true });
    await onMediaPublic.run(await eventFor("m1"));

    expect(fakeDb.read("publicMedia/m1")).toBeNull();
  });

  it("removes the mirror when the record is deleted", async () => {
    await writeMedia("m1", record);
    await onMediaPublic.run(await eventFor("m1"));

    await writeMedia("m1", null);
    await onMediaPublic.run(await eventFor("m1"));

    expect(fakeDb.read("publicMedia/m1")).toBeNull();
  });
});
