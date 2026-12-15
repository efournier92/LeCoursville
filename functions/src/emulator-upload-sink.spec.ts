import { beforeEach, describe, expect, it, vi } from "vitest";

const storageMock = vi.hoisted(() => ({
  save: vi.fn(async (): Promise<void> => {}),
}));

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

vi.mock("firebase-admin/storage", () => ({
  getStorage: () => ({
    bucket: () => ({
      file: () => ({ save: storageMock.save }),
    }),
  }),
}));

import { emulatorUploadSinkHandler } from "./emulator-upload-sink";
import { fakeDb, resetFakeState } from "./test-support";

const ORIGIN = "http://localhost:5000";
const TOKEN = "ticket-1";
const PATH = "userUploads/abc/batch/file.png";

interface MockResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: Buffer;
  status(code: number): MockResponse;
  setHeader(name: string, value: string): void;
  end(body?: unknown): void;
}

function makeResponse(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    headers: {},
    body: Buffer.alloc(0),
    status(code) {
      res.statusCode = code;
      return res;
    },
    setHeader(name, value) {
      res.headers[name.toLowerCase()] = value;
    },
    end(body) {
      if (body !== undefined) {
        res.body = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
      }
    },
  };
  return res;
}

async function call(overrides: {
  method?: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  rawBody?: Buffer;
}): Promise<MockResponse> {
  const res = makeResponse();
  await emulatorUploadSinkHandler(
    {
      method: "PUT",
      query: { token: TOKEN },
      headers: { "content-type": "image/png" },
      rawBody: Buffer.from("bytes"),
      ...overrides,
    } as never,
    res as never
  );
  return res;
}

function seedTicket(overrides: Record<string, unknown> = {}): Promise<void> {
  return fakeDb
    .ref(`uploadTickets/${TOKEN}`)
    .set({
      path: PATH,
      contentType: "image/png",
      maxBytes: 10,
      expiresAt: Date.now() + 60_000,
      ...overrides,
    }) as Promise<void>;
}

describe("emulatorUploadSink", () => {
  beforeEach(() => {
    resetFakeState();
    storageMock.save.mockClear();
    process.env.FUNCTIONS_EMULATOR = "true";
  });

  it("returns 404 outside the emulator", async () => {
    delete process.env.FUNCTIONS_EMULATOR;
    const res = await call({});
    expect(res.statusCode).toBe(404);
  });

  it("answers OPTIONS with the documented CORS headers", async () => {
    const res = await call({ method: "OPTIONS" });
    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(ORIGIN);
    expect(res.headers["access-control-allow-methods"]).toBe("PUT, OPTIONS");
    expect(res.headers["access-control-allow-headers"]).toBe("content-type");
  });

  it("consumes the ticket and saves the bytes once", async () => {
    await seedTicket();

    const first = await call({});
    expect(first.statusCode).toBe(200);
    expect(storageMock.save).toHaveBeenCalledWith(Buffer.from("bytes"), {
      contentType: "image/png",
      resumable: false,
    });
    expect(fakeDb.read(`uploadTickets/${TOKEN}`)).toBeNull();

    const replay = await call({});
    expect(replay.statusCode).toBe(410);
    expect(storageMock.save).toHaveBeenCalledTimes(1);
  });

  it("rejects a missing token and a missing or expired ticket", async () => {
    const missingToken = await call({ query: {} });
    expect(missingToken.statusCode).toBe(401);

    const missingTicket = await call({});
    expect(missingTicket.statusCode).toBe(410);

    await seedTicket({ expiresAt: Date.now() - 1000 });
    expect((await call({})).statusCode).toBe(410);
  });

  it("rejects a body over maxBytes and a mismatched content type", async () => {
    await seedTicket({ maxBytes: 3 });
    expect((await call({})).statusCode).toBe(413);

    await seedTicket();
    expect((await call({ headers: { "content-type": "text/plain" } })).statusCode).toBe(415);
    expect(storageMock.save).not.toHaveBeenCalled();
  });

  it("treats a missing content type as octet-stream", async () => {
    await seedTicket({ contentType: "application/octet-stream" });
    const res = await call({ headers: {} });
    expect(res.statusCode).toBe(200);
  });
});
