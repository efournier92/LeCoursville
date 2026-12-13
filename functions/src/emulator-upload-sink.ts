import type { Response } from "express";
import { getDatabase, type Reference } from "firebase-admin/database";
import { getStorage } from "firebase-admin/storage";
import { onRequest, type Request } from "firebase-functions/v2/https";
import { REGION } from "./config";

const CORS_ORIGIN = "http://localhost:5000";

interface UploadTicket {
  path: string;
  contentType: string;
  maxBytes: number;
  expiresAt: number;
}

function header(req: Request, name: string): string {
  const value = req.headers[name];
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return typeof value === "string" ? value : "";
}

function queryValue(req: Request, name: string): string {
  const value = (req.query as Record<string, unknown>)[name];
  if (typeof value === "string") {
    return value;
  }
  return Array.isArray(value) && typeof value[0] === "string" ? value[0] : "";
}

function requestBody(req: Request): Buffer {
  if (Buffer.isBuffer(req.rawBody)) {
    return req.rawBody;
  }
  const body = req.body as unknown;
  if (Buffer.isBuffer(body)) {
    return body;
  }
  if (typeof body === "string") {
    return Buffer.from(body);
  }
  return body instanceof Uint8Array ? Buffer.from(body) : Buffer.alloc(0);
}

function baseType(value: string): string {
  return value.split(";")[0].trim().toLowerCase();
}

/**
 * Consumes the ticket so a replay cannot land a second write. The Admin SDK
 * transaction aborts on a cold local cache in the database emulator, so there we
 * use the same get-then-write fallback as helpers.compareAndSet.
 */
async function consumeTicket(ref: Reference): Promise<boolean> {
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
    if (!(await ref.get()).exists()) {
      return false;
    }
    await ref.remove();
    return true;
  }
  const claim = await ref.transaction((current) => (current === null ? undefined : null));
  return claim.committed;
}

export async function emulatorUploadSinkHandler(
  req: Request,
  res: Response
): Promise<void> {
  res.setHeader("Access-Control-Allow-Origin", CORS_ORIGIN);

  if (process.env.FUNCTIONS_EMULATOR !== "true") {
    res.status(404).end();
    return;
  }

  const method = (req.method ?? "").toUpperCase();
  if (method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "PUT, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type");
    res.setHeader("Access-Control-Max-Age", "3600");
    res.status(204).end();
    return;
  }

  if (method !== "PUT") {
    res.status(405).end();
    return;
  }

  const token = queryValue(req, "token");
  if (!token) {
    res.status(401).end();
    return;
  }

  const ref = getDatabase().ref(`uploadTickets/${token}`);
  const ticket = (await ref.get()).val() as UploadTicket | null;
  if (!ticket || ticket.expiresAt < Date.now()) {
    if (ticket) {
      await ref.remove();
    }
    res.status(410).end();
    return;
  }

  const body = requestBody(req);
  const contentLength = Number(header(req, "content-length"));
  if (
    body.length > ticket.maxBytes ||
    (Number.isFinite(contentLength) && contentLength > ticket.maxBytes)
  ) {
    res.status(413).end();
    return;
  }

  // A missing header means the browser sent no type; treat it as octet-stream.
  const provided = baseType(header(req, "content-type") || "application/octet-stream");
  if (provided !== baseType(ticket.contentType)) {
    res.status(415).end();
    return;
  }

  // Consume the ticket atomically so a replay cannot land a second write.
  if (!(await consumeTicket(ref))) {
    res.status(410).end();
    return;
  }

  await getStorage()
    .bucket()
    .file(ticket.path)
    .save(body, { contentType: ticket.contentType, resumable: false });

  res.status(200).end();
}

export const emulatorUploadSink = onRequest(
  { region: REGION },
  emulatorUploadSinkHandler
);
