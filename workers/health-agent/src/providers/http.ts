import { mergeDays, reading, type WearableRecord } from "../../../../shared/wearables";
import { HttpError } from "../http";
import type { Fetch, SyncResult } from "./types";

export type Json = Record<string, unknown>;

/** The provider no longer accepts our token, so the user has to reconnect. */
export class ReauthRequired extends HttpError {
  constructor(provider: string) {
    super(409, `Reconnect ${provider} to continue`, { code: "reauth_required" });
    this.name = "ReauthRequired";
  }
}

/** The token was refused. It may only need a refresh. */
export class Unauthorized extends Error {}

const TIMEOUT_MS = 20_000;
/** Some providers, Oura among them, refuse requests without one. */
const USER_AGENT = "OpenFit/1.0";

export async function providerFetch(fetchImpl: Fetch, provider: string, url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("User-Agent", USER_AGENT);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  let response: Response;
  try {
    response = await fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new HttpError(502, `${provider} could not be reached`);
  }
  if (response.status === 401) throw new Unauthorized(provider);
  if (response.status === 429) throw new HttpError(429, `${provider} is limiting requests. Try again later.`);
  if (!response.ok) throw new HttpError(502, `${provider} returned an error`, { upstreamStatus: response.status });
  return response;
}

export async function providerJson(fetchImpl: Fetch, provider: string, url: string, init?: RequestInit): Promise<unknown> {
  const response = await providerFetch(fetchImpl, provider, url, init);
  // Polar answers 204 when there is nothing to report.
  if (response.status === 204) return null;
  try {
    return await response.json();
  } catch {
    throw new HttpError(502, `${provider} returned an unreadable response`);
  }
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
export const basic = (id: string, secret: string) => ({ Authorization: `Basic ${btoa(`${id}:${secret}`)}` });

export function asRecord(value: unknown): Json {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
}

export function asList(value: unknown): Json[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}

export const asText = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** Identifiers arrive as strings or numbers. */
export const asId = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? String(value) : asText(value));

/** An ISO instant in UTC, or null. Text without a zone is read as UTC. */
export function asInstant(value: unknown): string | null {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? new Date(value).toISOString() : null;
  const text = asText(value);
  if (!text) return null;
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text.replace(" ", "T")}Z`;
  const time = Date.parse(zoned);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export const isoDay = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);

/** Calendar date of an instant at an offset such as `-05:00`. */
export function dayAtOffset(instant: string, offset: unknown): string {
  const match = typeof offset === "string" ? offset.match(/^([+-])(\d{2}):?(\d{2})$/) : null;
  const minutes = match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
  return isoDay(new Date(Date.parse(instant) + minutes * 60_000));
}

/** Follows page tokens, with a ceiling so a misbehaving provider cannot loop forever. */
export async function allPages(fetchPage: (token: string | null) => Promise<{ items: Json[]; next: string | null }>, maxPages = 40): Promise<Json[]> {
  const items: Json[] = [];
  let token: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const result: { items: Json[]; next: string | null } = await fetchPage(token);
    items.push(...result.items);
    if (!result.next || result.next === token) return items;
    token = result.next;
  }
  throw new HttpError(502, "The provider returned too many pages");
}

/** A 4xx answer, such as a permission the user did not grant, stays the same however often we ask. */
function isRefusal(reason: unknown) {
  const status = reason instanceof HttpError ? Number(asRecord(reason.details).upstreamStatus) : Number.NaN;
  return status >= 400 && status < 500;
}

/**
 * Loads each data type on its own, so one refused permission does not lose the
 * rest. A rejected token still stops everything, and if nothing loads at all
 * the first error is reported.
 */
export async function collect(parts: Record<string, () => Promise<(WearableRecord | null)[]>>): Promise<SyncResult> {
  const names = Object.keys(parts);
  const results = await Promise.allSettled(names.map((name) => parts[name]()));
  const failures = results.filter((result): result is PromiseRejectedResult => result.status === "rejected").map((result) => result.reason as unknown);
  const unauthorized = failures.find((reason) => reason instanceof Unauthorized);
  if (unauthorized) throw unauthorized;
  if (failures.length === names.length) throw failures[0];
  return {
    records: results.flatMap((result) => (result.status === "fulfilled" ? result.value.filter((record): record is WearableRecord => record !== null) : [])),
    warnings: names.filter((_, index) => results[index].status === "rejected"),
    retry: failures.some((reason) => !isRefusal(reason))
  };
}

/** One row per day, however many endpoints described it. */
export function joinDays(records: WearableRecord[]): WearableRecord[] {
  return [...records.filter((record) => record.kind !== "day"), ...mergeDays(records.map((record) => (record.kind === "day" ? record : null)))];
}

/** Adds the values that are present. Null when none are, so "not reported" never becomes zero. */
export function sumReadings(values: unknown[], scale = 1): number | null {
  const present = values.map((value) => reading(value, 0, scale)).filter((value): value is number => value !== null);
  return present.length ? present.reduce((sum, value) => sum + value, 0) : null;
}
