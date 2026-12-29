import { Schema, model, models, type Model } from 'mongoose';

/**
 * The history of who did what: approvals, owner phone views, sold-out changes, staff changes and so on.
 * lib/audit.ts writes it, and the CEO dashboard, approval page and settings page read it.
 *
 * APPEND-ONLY. This model refuses to edit or delete a line, so no code in this project (now or later)
 * can quietly rewrite the history by accident. There is also NO delete-after rule on purpose: history is kept.
 */

const auditLogSchema = new Schema(
  {
    /** Who did it. Empty for visitors who are not logged in (for example a sale request). */
    actorId: { type: Schema.Types.ObjectId, ref: 'User', immutable: true },
    /** For example PROPERTY_APPROVED. lib/audit.ts tidies it into CAPITALS_WITH_UNDERSCORES. */
    action: { type: String, required: true, trim: true, maxlength: 60, immutable: true },
    /** For example Property, User, Banner. */
    entityType: { type: String, required: true, trim: true, maxlength: 40, immutable: true },
    /** For example PE-2026-00124 or a record id. */
    entityId: { type: String, required: true, trim: true, maxlength: 80, immutable: true },
    /** Extra facts. lib/audit.ts has already replaced passwords, phones and emails with "[hidden]". */
    details: { type: Schema.Types.Mixed, immutable: true },
  },
  // Only a creation time. A line never changes, so there is no "updated" time.
  { timestamps: { createdAt: true, updatedAt: false } },
);

/* ---------- append-only ---------- */
const MESSAGE = 'AUDIT_LOG_IS_APPEND_ONLY: audit lines cannot be changed or deleted.';

const BLOCKED = ['updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete', 'deleteOne', 'deleteMany'] as const;

for (const op of BLOCKED) {
  auditLogSchema.pre(op, function (next) {
    next(new Error(MESSAGE));
  });
}

// doc.save() on a line that already exists, and doc.deleteOne()
auditLogSchema.pre('save', function (next) {
  if (!this.isNew) return next(new Error(MESSAGE));
  next();
});
auditLogSchema.pre('deleteOne', { document: true, query: false }, function (next) {
  next(new Error(MESSAGE));
});

/* ---------- indexes ---------- */
// One record's history, oldest first (the approval page)
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: 1 });
// What one person did (and the "owner phone viewed in the last 5 minutes" check)
auditLogSchema.index({ actorId: 1, createdAt: -1 });
// "Every sold-out change" and similar
auditLogSchema.index({ action: 1, createdAt: -1 });
// The latest activity (dashboard and settings pages)
auditLogSchema.index({ createdAt: -1 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const AuditLog: Model<any> = (models.AuditLog as Model<any> | undefined) ?? model('AuditLog', auditLogSchema);

export default AuditLog;