// Types for the parts of lib.mjs that TypeScript tests use.
export const ROOT: string;
export const BASE: string;
export const DIST: string;
export const UPLOADS: string;
export function resetDatabase(): void;
export function clearRateLimits(): void;
export function resetSite(base?: string): Promise<void>;
export function sql(query: string): string;
export function sqlNum(query: string): number;
export function mailCount(): number;
export function resetMail(): void;
export function lastMail(): { headers: Record<string, string>; body: string };
export function fetchDrained(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; headers: Headers; body: Buffer }>;
