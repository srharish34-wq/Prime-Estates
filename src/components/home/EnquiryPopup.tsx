
'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { X, Loader2, MessageCircle, CheckCircle2 } from 'lucide-react';
import FormField from '@/components/ui/FormField';
import {
  cleanPhone,
  isIndianMobile,
  isEmail,
  postJson,
  type FieldErrors,
} from '@/lib/form-utils';

const EMPTY = {
  name: '',
  phone: '',
  email: '',
  interest: 'BUY',
  message: '',
  website: '',
};

const POPUP_DELAY = 1 * 60 * 1000;
const SESSION_KEY = 'prime-estates-enquiry-submitted';

const inputClass =
  'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-navy-700 focus:ring-2 focus:ring-navy-100';

export default function EnquiryPopup() {
  const [isOpen, setIsOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  // Show the popup after 2 minutes, then repeat 2 minutes after closing.
  useEffect(() => {
    if (submitted || success) return;

    try {
      if (sessionStorage.getItem(SESSION_KEY) === '1') {
        setSubmitted(true);
        return;
      }
    } catch {
      // Continue without session storage if the browser blocks it.
    }

    if (isOpen) return;

    const timer = window.setTimeout(() => {
      setIsOpen(true);
    }, POPUP_DELAY);

    return () => window.clearTimeout(timer);
  }, [isOpen, submitted, success]);

  // Close the popup using the Escape key.
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !loading) {
        setIsOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, loading]);

  function closePopup() {
    if (loading) return;
    setIsOpen(false);
  }

  function validate() {
    const next: FieldErrors = {};

    if (values.name.trim().length < 2) {
      next.name = 'Please enter your name.';
    }

    if (!isIndianMobile(values.phone)) {
      next.phone = 'Enter a valid 10-digit Indian mobile number.';
    }

    if (values.email.trim() && !isEmail(values.email)) {
      next.email = 'Enter a valid email address.';
    }

    if (values.message.trim().length < 5) {
      next.message = 'Please enter at least 5 characters.';
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setServerError('');

    if (!validate()) return;

    setLoading(true);

    const result = await postJson('/api/enquiries', {
      name: values.name.trim(),
      phone: cleanPhone(values.phone),
      email: values.email.trim(),
      interest: values.interest,
      message: values.message.trim(),
      website: values.website,
    });

    setLoading(false);

    if (!result.ok) {
      setServerError(result.error || 'Unable to submit your enquiry. Please try again.');
      if (result.fieldErrors) setErrors(result.fieldErrors);
      return;
    }

    setSuccess(true);
    setSubmitted(true);

    try {
      sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // The current component state still prevents another popup.
    }
  }

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/65 p-4 backdrop-blur-sm"
      onClick={closePopup}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="enquiry-popup-title"
        className="relative my-auto w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="bg-navy-900 px-6 py-6 text-white">
          <button
            type="button"
            onClick={closePopup}
            disabled={loading}
            aria-label="Close enquiry form"
            className="absolute right-4 top-4 rounded-full p-2 text-white/80 transition hover:bg-white/15 hover:text-white disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/10">
            <MessageCircle className="h-6 w-6" />
          </div>

          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-300">
            Prime Estates
          </p>

          <h2 id="enquiry-popup-title" className="mt-2 text-2xl font-semibold">
            Let us help you find the right property
          </h2>

          <p className="mt-2 text-sm text-white/75">
            Share your requirements. Our team will get in touch with you.
          </p>
        </div>

        <div className="p-6">
          {success ? (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto h-14 w-14 text-green-600" />
              <h3 className="mt-4 text-xl font-semibold text-slate-900">
                Enquiry submitted!
              </h3>
              <p className="mt-2 text-sm text-slate-600">
                Thank you for contacting Prime Estates. Our team will contact you soon.
              </p>
              <button
                type="button"
                onClick={closePopup}
                className="mt-6 rounded-xl bg-navy-900 px-6 py-3 text-sm font-semibold text-white hover:bg-navy-800"
              >
                Close
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <FormField label="Your name" htmlFor="popup-name" required error={errors.name}>
                <input
                  id="popup-name"
                  className={inputClass}
                  value={values.name}
                  onChange={(e) => setValues({ ...values, name: e.target.value })}
                  placeholder="Enter your full name"
                  autoComplete="name"
                  maxLength={80}
                />
              </FormField>

              <FormField label="Mobile number" htmlFor="popup-phone" required error={errors.phone}>
                <input
                  id="popup-phone"
                  className={inputClass}
                  value={values.phone}
                  onChange={(e) => setValues({ ...values, phone: e.target.value })}
                  placeholder="10-digit mobile number"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  maxLength={16}
                />
              </FormField>

              <FormField label="Email address" htmlFor="popup-email" error={errors.email}>
                <input
                  id="popup-email"
                  className={inputClass}
                  value={values.email}
                  onChange={(e) => setValues({ ...values, email: e.target.value })}
                  placeholder="Optional"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                />
              </FormField>

              <FormField label="I am interested in" htmlFor="popup-interest" required>
                <select
                  id="popup-interest"
                  className={inputClass}
                  value={values.interest}
                  onChange={(e) => setValues({ ...values, interest: e.target.value })}
                >
                  <option value="BUY">Buying a property</option>
                  <option value="SELL">Selling a property</option>
                  <option value="JOINT_VENTURE">Joint venture</option>
                  <option value="OTHER_SERVICE">Other services</option>
                  <option value="OTHER">Other</option>
                </select>
              </FormField>

              <FormField label="Your requirements" htmlFor="popup-message" required error={errors.message}>
                <textarea
                  id="popup-message"
                  className={`${inputClass} min-h-24 resize-y`}
                  value={values.message}
                  onChange={(e) => setValues({ ...values, message: e.target.value })}
                  placeholder="Tell us what kind of property you are looking for..."
                  maxLength={1200}
                  rows={3}
                />
              </FormField>

              {/* Honeypot field for spam protection */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="popup-website">Website</label>
                <input
                  id="popup-website"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={values.website}
                  onChange={(e) => setValues({ ...values, website: e.target.value })}
                />
              </div>

              {serverError && (
                <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  {serverError}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-3.5 text-sm font-semibold text-white shadow-md transition hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Sending...
                  </>
                ) : (
                  'Submit Enquiry'
                )}
              </button>

              <p className="text-center text-xs text-slate-500">
                Your details will be shared with the Prime Estates team to respond to your enquiry.
              </p>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
