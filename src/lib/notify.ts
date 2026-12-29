import { Resend } from 'resend';
import { connectDB } from '@/lib/db';
import { SITE } from '@/lib/site-config';
import Notification from '@/models/Notification';
import User from '@/models/User';

/**
 * Sends one notification to one person.
 *  1. An in-app notification is saved. This is the real one (the bell in the sidebar and the Notifications page).
 *     If it cannot be saved, this function throws, and the caller decides what to do (all callers catch it).
 *  2. IF email is set up (RESEND_API_KEY and EMAIL_FROM) and the person has an email address, a copy is emailed.
 *     An email problem is only logged. It never turns into an error, and never takes longer than 4 seconds.
 *
 * Visitors' words go into notifications, so everything is treated as plain text: nothing can run as code
 * in the page (React escapes it) or in the email (it is escaped below).
 */

export interface NotifyInput {
  userId: string;
  /** For example NEW_ENQUIRY, APPROVED, SOLD. Anything unusual becomes GENERAL. */
  type: string;
  title: string;
  message?: string;
  /** A path on this site, such as /ceo/leads. Anything else is dropped. */
  link?: string;
}

const OBJECT_ID = /^[a-f\d]{24}$/i;
const TYPE = /^[A-Z][A-Z0-9_]{1,39}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMAIL_TIMEOUT_MS = 4000;

// Control characters (tabs and new lines are turned into spaces first).
const CONTROL = /[\u0000-\u001F\u007F]/g;

/** One tidy line of plain text. */
const oneLine = (value: unknown, max: number) =>
  String(value ?? '')
    .replace(CONTROL, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

function safeLink(raw: unknown): string {
  const v = String(raw ?? '').trim();
  return v.startsWith('/') && !v.startsWith('//') && !/[\s\\]/.test(v) ? v.slice(0, 200) : '';
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

let resend: Resend | null = null;

async function emailCopy(userId: string, title: string, message: string, link: string): Promise<void> {
  try {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!apiKey || !from) return; // email is switched off

    const user = await User.findById(userId).select('email isActive').lean<{ email?: string; isActive?: boolean } | null>();
    const to = (user?.email ?? '').trim();
    if (!user || user.isActive === false || !EMAIL.test(to)) return;

    resend ??= new Resend(apiKey);

    const base = SITE.url.replace(/\/$/, '');
    const url = `${base}${link || ''}`;
    const subject = `${SITE.name}: ${title}`.slice(0, 150); // one line, so nothing can be added to the email headers
    const html = `<!doctype html><html><body style="margin:0;background:#f3f6fb;font-family:Arial,Helvetica,sans-serif;color:#1b2430">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:#0b2a5b;padding:18px 24px;color:#ffffff;font-size:18px;font-weight:bold">${escapeHtml(SITE.name)}</td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 12px;font-size:20px;color:#0b2a5b">${escapeHtml(title)}</h1>
${message ? `<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#475569">${escapeHtml(message)}</p>` : ''}
<a href="${escapeHtml(url)}" style="display:inline-block;background:#c9a24b;color:#06162f;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Open</a>
</td></tr></table></td></tr></table></body></html>`;
    const text = `${title}\n\n${message ? `${message}\n\n` : ''}${url}`;

    const send = resend.emails.send({ from, to, subject, html, text });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), EMAIL_TIMEOUT_MS);
    });

    let result: Awaited<typeof send> | 'timeout';
    try {
      result = await Promise.race([send, timeout]);
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (result === 'timeout') console.error('[notify] the email took too long and was skipped.');
    else if (result.error) console.error('[notify] the email could not be sent:', result.error.message);
  } catch (err) {
    console.error('[notify] the email could not be sent:', err);
  }
}

export async function notifyUser(input: NotifyInput): Promise<void> {
  const userId = String(input.userId ?? '');
  if (!OBJECT_ID.test(userId)) throw new Error('NOTIFY_INVALID_USER');

  const type = TYPE.test(String(input.type)) ? String(input.type) : 'GENERAL';
  const title = oneLine(input.title, 120) || 'Notification';
  const message = oneLine(input.message, 500);
  const link = safeLink(input.link);

  await connectDB();
  await Notification.create({ userId, type, title, message, link, isRead: false });

  // The in-app notification is saved. The email is a bonus, and it can never fail this call.
  await emailCopy(userId, title, message, link);
}