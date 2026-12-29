import { Schema, model, models, type Model } from 'mongoose';

/**
 * One in-app notification for one person (the bell and the Notifications page).
 * lib/notify.ts creates these. A visitor's words can end up in `message`, so it is always shown as plain text.
 * Notifications are deleted by MongoDB itself 180 days after they were made.
 */

const KEEP_DAYS = 180;

const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: [true, 'User is required.'] },
    /** For example APPROVED, REJECTED, NEEDS_CORRECTION, SOLD, NEW_ENQUIRY. Unknown types show as general. */
    type: { type: String, default: 'GENERAL', trim: true, match: [/^[A-Z][A-Z0-9_]{1,39}$/, 'Invalid notification type.'] },
    title: { type: String, required: [true, 'Title is required.'], trim: true, maxlength: 120 },
    message: { type: String, default: '', trim: true, maxlength: 500 },
    /** A path on this site, such as /ceo/leads. Never a full address. */
    link: {
      type: String,
      default: '',
      trim: true,
      maxlength: 200,
      validate: { validator: (v: string) => v === '' || (v.startsWith('/') && !v.startsWith('//')), message: 'The link must be a path on this site.' },
    },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true },
);

// A person's list (newest first) and their unread count
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, isRead: 1 });
// Automatic clean-up
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 60 * 60 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Notification: Model<any> = (models.Notification as Model<any> | undefined) ?? model('Notification', notificationSchema);

export default Notification;