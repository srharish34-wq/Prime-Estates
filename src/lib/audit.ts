import { Types } from 'mongoose';
import { connectDB } from '@/lib/db';
import AuditLog from '@/models/AuditLog';

/**
 * Writes one line to the audit log: who did what, to which record, and when.
 *  - actorId is optional, because visitors who send a sale request are not logged in.
 *  - This function THROWS if the line cannot be saved. That is on purpose: the owner-details route
 *    refuses to show a phone number unless the view was logged first. Routes where the action matters more
 *    than the log catch the error themselves.
 *  - Secrets never reach the log: anything in `details` whose name looks like a password, token, hash, phone
 *    or email is replaced by "[hidden]", and long text is cut.
 *  - The log is append-only. Nothing in this project edits or deletes a log line.
 */

export interface AuditEntry {
  actorId?: string | null;
  /** For example PROPERTY_APPROVED. Anything else is tidied into CAPITALS_WITH_UNDERSCORES. */
  action: string;
  /** For example Property, User, Banner. */
  entityType: string;
  /** For example PE-2026-00124 or a record id. */
  entityId: string;
  details?: Record<string, unknown>;
}

const OBJECT_ID = /^[a-f\d]{24}$/i;
const SECRET_KEY = /pass(word)?|secret|token|hash|cookie|authorization|phone|email/i;
const MAX_DEPTH = 3;
const MAX_STRING = 500;
const MAX_ITEMS = 20;
const MAX_JSON = 4000;

function clean(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.slice(0, MAX_STRING);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Types.ObjectId) return value.toString();
  if (depth >= MAX_DEPTH) return '[too deep]';

  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((v) => clean(v, depth + 1));

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, 30)) {
      out[key.slice(0, 60)] = SECRET_KEY.test(key) ? '[hidden]' : clean(v, depth + 1);
    }
    return out;
  }
  return String(value).slice(0, MAX_STRING);
}

function cleanDetails(details: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!details || typeof details !== 'object') return undefined;
  const cleaned = clean(details, 0) as Record<string, unknown>;
  if (Object.keys(cleaned).length === 0) return undefined;
  // One huge entry must never fill the database.
  return JSON.stringify(cleaned).length > MAX_JSON ? { truncated: true } : cleaned;
}

export async function audit(entry: AuditEntry): Promise<void> {
  const action = String(entry.action ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  const entityType = String(entry.entityType ?? '').trim().slice(0, 40);
  const entityId = String(entry.entityId ?? '').trim().slice(0, 80);
  if (!action || !entityType || !entityId) throw new Error('AUDIT_INVALID: action, entityType and entityId are required.');

  const actor = entry.actorId ? String(entry.actorId) : '';
  const details = cleanDetails(entry.details);

  await connectDB();
  await AuditLog.create({
    ...(OBJECT_ID.test(actor) ? { actorId: actor } : {}),
    action,
    entityType,
    entityId,
    ...(details ? { details } : {}),
  });
}