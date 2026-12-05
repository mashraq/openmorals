import { existsSync, readFileSync } from 'node:fs';
import { redactSecrets } from '../scanner/redact.js';

export type Json = Record<string, unknown>;

export function isObj(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Text from the settings or the hook, safe to print: secrets masked. */
export function safe(text: string): string {
  return redactSecrets(text);
}

export function readJson(path: string): { ok: true; value: unknown } | { ok: false; error: string } | null {
  if (!existsSync(path)) return null;
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, '')) };
  } catch (e) {
    // Only where the error is: a parser's message can quote the file's text.
    const m = /position (\d+)|line (\d+) column (\d+)/.exec(e instanceof Error ? e.message : String(e));
    return { ok: false, error: m === null ? 'parse error' : m[1] !== undefined ? `at position ${m[1]}` : `at line ${m[2] ?? ''} column ${m[3] ?? ''}` };
  }
}

export function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}
