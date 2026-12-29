'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2, Plus, Save, Send } from 'lucide-react';
import { toast } from 'sonner';
import FormField from '@/components/ui/FormField';
import FormSuccess from '@/components/ui/FormSuccess';
import LocationSelect from '@/components/forms/LocationSelect';
import ImageUploader, { type UploadedImage } from '@/components/forms/ImageUploader';
import OwnerFields from '@/components/forms/OwnerFields';
import {
  AREA_UNIT_OPTIONS, CATEGORY_OPTIONS, FEATURE_SUGGESTIONS, MAX_IMAGES, SUBTYPES, hasBedrooms, type CategoryKey,
} from '@/lib/constants';
import { formatPrice } from '@/lib/format';
import { cleanPhone, focusFirstError, isEmail, isIndianMobile, postJson, type FieldErrors } from '@/lib/form-utils';
import type { WorkerPropertyDetail } from '@/types/worker';

type Mode = 'worker' | 'customer';

interface Props {
  mode: Mode;
  /** Worker mode only: an existing draft or a record that needs correction. */
  initial?: WorkerPropertyDetail;
}

interface Values {
  title: string;
  category: CategoryKey | '';
  subtype: string;
  listingType: 'SALE' | 'RENT';
  priceOnRequest: boolean;
  price: string;
  area: string;
  areaUnit: string;
  bedrooms: string;
  description: string;
  features: string[];
  state: string;
  district: string;
  city: string;
  address: string;
  landmark: string;
  ownerName: string;
  ownerPhone: string;
  ownerEmail: string;
  consent: boolean;
  website: string; // honeypot
}

interface SaveResult {
  propertyId?: string;
  status?: string;
  hasOwnerContact?: boolean;
  ownerPhoneMasked?: string;
}

const EMPTY: Values = {
  title: '', category: '', subtype: '', listingType: 'SALE', priceOnRequest: false, price: '', area: '',
  areaUnit: 'SQFT', bedrooms: '', description: '', features: [], state: '', district: '', city: '',
  address: '', landmark: '', ownerName: '', ownerPhone: '', ownerEmail: '', consent: false, website: '',
};

function fromInitial(d?: WorkerPropertyDetail): Values {
  if (!d) return EMPTY;
  return {
    ...EMPTY,
    title: d.title,
    category: d.category,
    subtype: d.subtype,
    listingType: d.listingType,
    priceOnRequest: d.priceOnRequest,
    price: d.price ? String(d.price) : '',
    area: d.area ? String(d.area) : '',
    areaUnit: d.areaUnit || 'SQFT',
    bedrooms: d.bedrooms != null ? String(d.bedrooms) : '',
    description: d.description,
    features: d.features,
    state: d.state,
    district: d.district,
    city: d.city,
    address: d.address,
    landmark: d.landmark,
  };
}

const makeKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;

const toNum = (s: string) => (s.trim() === '' ? null : Number(s));

function validate(v: Values, imageCount: number, mode: Mode, submit: boolean, ownerSaved: boolean): FieldErrors {
  const e: FieldErrors = {};

  if (v.title.trim().length < (submit ? 5 : 3)) {
    e.title = submit ? 'Enter a title of at least 5 characters.' : 'Enter a title to save the draft.';
  }

  if (submit) {
    if (!v.category) e.category = 'Please choose a category.';
    else if (!v.subtype) e.subtype = 'Please choose a property type.';
    if (!v.priceOnRequest && !(Number(v.price) > 0)) e.price = 'Enter the price, or tick "Price on request".';
    if (!(Number(v.area) > 0)) e.area = 'Enter the area.';
    const bed = v.bedrooms.trim();
    if (bed && !(Number.isInteger(Number(bed)) && Number(bed) >= 0 && Number(bed) <= 50)) e.bedrooms = 'Enter a whole number.';
    if (v.description.trim().length < 20) e.description = 'Please write at least 20 characters.';
    if (!v.state) e.state = 'Please select a state.';
    else if (!v.district) e.district = 'Please select a district.';
    if (v.address.trim().length < 5) e.address = 'Enter the street or locality.';
    if (imageCount < 1) e.images = 'Add at least one photo.';

    if (mode === 'worker') {
      if (!ownerSaved && v.ownerName.trim().length < 2) e.ownerName = 'Enter the owner name.';
      if (!ownerSaved && !isIndianMobile(v.ownerPhone)) e.ownerPhone = 'Enter a valid 10-digit mobile number.';
    } else {
      if (v.ownerName.trim().length < 2) e.ownerName = 'Please enter your name.';
      if (!isIndianMobile(v.ownerPhone)) e.ownerPhone = 'Enter a valid 10-digit mobile number.';
      if (!v.consent) e.consent = 'Please tick the box so we can contact you and publish the listing.';
    }
  }

  if (v.ownerPhone.trim() && !isIndianMobile(v.ownerPhone)) e.ownerPhone = 'Enter a valid 10-digit mobile number.';
  if (v.ownerEmail.trim() && !isEmail(v.ownerEmail)) e.ownerEmail = 'Enter a valid email address.';
  return e;
}

function SectionTitle({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="mb-5">
      <h3 className="flex items-center gap-3 font-display text-xl">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gold-gradient text-xs font-bold text-navy-950">{n}</span>
        {title}
      </h3>
      {hint ? <p className="mt-1 pl-10 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export default function PropertyForm({ mode, initial }: Props) {
  const worker = mode === 'worker';

  const [values, setValues] = useState<Values>(() => fromInitial(initial));
  const [images, setImages] = useState<UploadedImage[]>(() =>
    (initial?.images ?? []).map((i) => ({ path: i.path, previewUrl: i.url })),
  );
  const [draftKey, setDraftKey] = useState(makeKey);
  const [recordId, setRecordId] = useState<string | null>(initial?.propertyId ?? null);
  const [ownerSaved, setOwnerSaved] = useState(!!initial?.hasOwnerContact);
  const [ownerMask, setOwnerMask] = useState<string | null>(initial?.ownerPhoneMasked || null);

  const [errors, setErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null);
  const [dirty, setDirty] = useState(false);
  const [done, setDone] = useState<string | null>(null); // property id (worker) or 'customer'
  const [customFeature, setCustomFeature] = useState('');

  // Warn before leaving with unsaved work.
  useEffect(() => {
    if (!dirty || done) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, done]);

  const clearErrors = (...keys: string[]) =>
    setErrors((prev) => {
      if (!keys.some((k) => prev[k])) return prev;
      const next = { ...prev };
      keys.forEach((k) => delete next[k]);
      return next;
    });

  const set = <K extends keyof Values>(key: K, val: Values[K]) => {
    setValues((p) => ({ ...p, [key]: val }));
    clearErrors(key as string);
    setDirty(true);
  };

  function pickCategory(category: CategoryKey | '') {
    setValues((p) => ({ ...p, category, subtype: '', bedrooms: '' }));
    clearErrors('category', 'subtype');
    setDirty(true);
  }

  function toggleFeature(f: string) {
    setValues((p) => {
      const has = p.features.some((x) => x.toLowerCase() === f.toLowerCase());
      if (has) return { ...p, features: p.features.filter((x) => x.toLowerCase() !== f.toLowerCase()) };
      if (p.features.length >= 12) return p;
      return { ...p, features: [...p.features, f] };
    });
    setDirty(true);
  }

  function addCustomFeature() {
    const f = customFeature.trim().slice(0, 40);
    if (!f) return;
    setValues((p) =>
      p.features.some((x) => x.toLowerCase() === f.toLowerCase()) || p.features.length >= 12
        ? p
        : { ...p, features: [...p.features, f] },
    );
    setCustomFeature('');
    setDirty(true);
  }

  const featureChoices = Array.from(
    new Set([...(values.category ? FEATURE_SUGGESTIONS[values.category] : []), ...values.features]),
  );
  const showBedrooms = !!values.category && hasBedrooms(values.category, values.subtype);
  const pricePreview = Number(values.price) > 0 ? formatPrice(Number(values.price)) : '';

  function buildPayload(action: 'draft' | 'submit') {
    const base = {
      title: values.title.trim(),
      category: values.category,
      subtype: values.subtype,
      listingType: values.listingType,
      priceOnRequest: values.priceOnRequest,
      price: values.priceOnRequest ? null : toNum(values.price),
      area: toNum(values.area),
      areaUnit: values.areaUnit,
      bedrooms: showBedrooms ? toNum(values.bedrooms) : null,
      description: values.description.trim(),
      features: values.features,
      state: values.state,
      district: values.district,
      city: values.city.trim(),
      address: values.address.trim(),
      landmark: values.landmark.trim(),
      images: images.map((im, i) => ({ path: im.path, isCover: i === 0 })),
      draftKey,
    };
    if (worker) {
      return {
        ...base,
        action,
        id: recordId ?? undefined,
        // Only send owner details that were typed now. Empty means "keep what is saved".
        ...(values.ownerName.trim() ? { ownerName: values.ownerName.trim() } : {}),
        ...(values.ownerPhone.trim() ? { ownerPhone: cleanPhone(values.ownerPhone) } : {}),
      };
    }
    return {
      ...base,
      ownerName: values.ownerName.trim(),
      ownerPhone: cleanPhone(values.ownerPhone),
      ownerEmail: values.ownerEmail.trim().toLowerCase(),
      consent: values.consent,
      website: values.website,
    };
  }

  async function send(action: 'draft' | 'submit') {
    if (busy) return;
    setServerError('');

    const errs = validate(values, images.length, mode, action === 'submit', ownerSaved);
    if (Object.keys(errs).length) {
      setErrors(errs);
      focusFirstError(errs, 'pf');
      return;
    }

    setBusy(action);
    const result = await postJson<SaveResult>(worker ? '/api/worker/properties' : '/api/sale-requests', buildPayload(action));
    setBusy(null);

    if (!result.ok) {
      if (result.fieldErrors) {
        setErrors(result.fieldErrors);
        focusFirstError(result.fieldErrors, 'pf');
      }
      setServerError(result.error ?? 'Something went wrong. Please try again.');
      return;
    }

    setDirty(false);

    if (!worker) {
      setDone('customer');
      return;
    }

    const id = result.data?.propertyId ?? recordId;
    if (result.data?.hasOwnerContact) {
      setOwnerSaved(true);
      setOwnerMask(result.data.ownerPhoneMasked || null);
      // Owner details are now hidden for good: clear what was typed.
      setValues((p) => ({ ...p, ownerName: '', ownerPhone: '' }));
    }

    if (action === 'submit' && id) {
      setDone(id);
      return;
    }

    if (id) {
      setRecordId(id);
      // Keep the address bar pointing at this draft, so a refresh does not lose it.
      window.history.replaceState(null, '', `/worker/new-property?edit=${encodeURIComponent(id)}`);
      toast.success(`Draft saved (${id})`);
    }
  }

  function resetCustomer() {
    setValues(EMPTY);
    setImages([]);
    setErrors({});
    setDraftKey(makeKey());
    setDone(null);
    setDirty(false);
  }

  /* ---------- success screens ---------- */
  if (done && !worker) {
    return (
      <FormSuccess
        title="Thank you. Your property has been submitted."
        text="Our team will verify the details and call you on the number you gave. Your listing goes live only after it is approved."
        actionLabel="Submit another property"
        onAction={resetCustomer}
      />
    );
  }

  if (done && worker) {
    return (
      <div role="status" className="rounded-2xl border border-teal-500/30 bg-teal-500/5 px-6 py-12 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-teal-500/15">
          <CheckCircle2 className="h-8 w-8 text-teal-500" />
        </span>
        <h3 className="mt-5 font-display text-2xl">Submitted for approval</h3>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
          Property ID <strong className="text-navy-900">{done}</strong> is now pending CEO review. You will be notified
          when it is approved, rejected or needs a correction.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <a href="/worker/new-property" className="btn-gold">Add another property</a>
          <Link href={`/worker/my-uploads/${done}`} className="btn-outline">View submission</Link>
        </div>
      </div>
    );
  }

  const subtypeOptions = values.category ? SUBTYPES[values.category] : [];

  return (
    <form
      noValidate
      className="relative space-y-10"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        // Workers use the two buttons (so Enter never submits by accident). Customers have one button.
        if (!worker) void send('submit');
      }}
    >
      {/* 1. Details */}
      <section aria-label="Property details">
        <SectionTitle n={1} title="Property details" />
        <div className="space-y-4">
          <FormField label="Property title" htmlFor="pf-title" required error={errors.title} hint="Example: Modern 3 BHK house near Kovaipudur main road">
            <input id="pf-title" className="input" maxLength={120} value={values.title} onChange={(e) => set('title', e.target.value)} />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label="Category" htmlFor="pf-category" required error={errors.category}>
              <select id="pf-category" className="input" value={values.category} onChange={(e) => pickCategory(e.target.value as CategoryKey | '')}>
                <option value="">Select category</option>
                {CATEGORY_OPTIONS.map((c) => (<option key={c.value} value={c.value}>{c.label}</option>))}
              </select>
            </FormField>
            <FormField label="Property type" htmlFor="pf-subtype" required error={errors.subtype}>
              <select id="pf-subtype" className="input" value={values.subtype} onChange={(e) => set('subtype', e.target.value)} disabled={!values.category}>
                <option value="">{values.category ? 'Select type' : 'Select category first'}</option>
                {subtypeOptions.map((s) => (<option key={s.value} value={s.value}>{s.label}</option>))}
              </select>
            </FormField>
            <FormField label="Sale or rent" htmlFor="pf-listingType">
              <select id="pf-listingType" className="input" value={values.listingType} onChange={(e) => set('listingType', e.target.value as 'SALE' | 'RENT')}>
                <option value="SALE">For sale</option>
                <option value="RENT">For rent</option>
              </select>
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <FormField
                label={values.listingType === 'RENT' ? 'Rent per month (Rs.)' : 'Price (Rs.)'}
                htmlFor="pf-price"
                required={!values.priceOnRequest}
                error={errors.price}
                hint={pricePreview ? `Shown as ${pricePreview}` : undefined}
              >
                <input id="pf-price" className="input" inputMode="numeric" disabled={values.priceOnRequest} placeholder={values.priceOnRequest ? 'Price on request' : 'e.g. 8500000'} value={values.price} onChange={(e) => set('price', e.target.value.replace(/[^\d]/g, '').slice(0, 12))} />
              </FormField>
              <label className="mt-2 flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" className="h-4 w-4 rounded border-navy-200 accent-navy-900" checked={values.priceOnRequest} onChange={(e) => set('priceOnRequest', e.target.checked)} />
                Price on request
              </label>
            </div>
            <div className="grid grid-cols-[1fr_140px] gap-3">
              <FormField label="Area" htmlFor="pf-area" required error={errors.area}>
                <input id="pf-area" className="input" inputMode="decimal" placeholder="e.g. 1850" value={values.area} onChange={(e) => set('area', e.target.value.replace(/[^\d.]/g, '').slice(0, 12))} />
              </FormField>
              <FormField label="Unit" htmlFor="pf-areaUnit">
                <select id="pf-areaUnit" className="input" value={values.areaUnit} onChange={(e) => set('areaUnit', e.target.value)}>
                  {AREA_UNIT_OPTIONS.map((u) => (<option key={u.value} value={u.value}>{u.label}</option>))}
                </select>
              </FormField>
            </div>
          </div>

          {showBedrooms ? (
            <FormField label="Bedrooms" htmlFor="pf-bedrooms" error={errors.bedrooms} className="sm:max-w-[200px]">
              <input id="pf-bedrooms" className="input" inputMode="numeric" value={values.bedrooms} onChange={(e) => set('bedrooms', e.target.value.replace(/[^\d]/g, '').slice(0, 2))} />
            </FormField>
          ) : null}

          <FormField label="Description" htmlFor="pf-description" required error={errors.description} hint={`${values.description.trim().length}/2000 characters. Mention road access, nearby places, condition and anything a buyer should know.`}>
            <textarea id="pf-description" className="input min-h-[130px] resize-y" maxLength={2000} value={values.description} onChange={(e) => set('description', e.target.value)} />
          </FormField>

          <div>
            <span className="label">Features (optional)</span>
            <div className="flex flex-wrap gap-2">
              {featureChoices.map((f) => {
                const on = values.features.some((x) => x.toLowerCase() === f.toLowerCase());
                return (
                  <button key={f} type="button" onClick={() => toggleFeature(f)} aria-pressed={on}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${on ? 'border-navy-900 bg-navy-900 text-white' : 'border-navy-200 bg-white text-navy-800 hover:border-navy-400'}`}>
                    {f}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex max-w-sm gap-2">
              <input className="input" placeholder="Add your own feature" maxLength={40} value={customFeature} onChange={(e) => setCustomFeature(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomFeature(); } }} aria-label="Add your own feature" />
              <button type="button" onClick={addCustomFeature} className="btn-outline btn-sm shrink-0" aria-label="Add feature"><Plus className="h-4 w-4" /></button>
            </div>
            {values.features.length >= 12 ? <p className="mt-1 text-xs text-slate-500">You can add up to 12 features.</p> : null}
          </div>
        </div>
      </section>

      {/* 2. Location */}
      <section aria-label="Location" className="border-t border-navy-100 pt-10">
        <SectionTitle n={2} title="Location" />
        <div className="space-y-4">
          <LocationSelect
            idPrefix="pf"
            required
            showCity
            value={{ state: values.state, district: values.district, city: values.city }}
            errors={{ state: errors.state, district: errors.district, city: errors.city }}
            onChange={(loc) => { setValues((p) => ({ ...p, ...loc })); clearErrors('state', 'district'); setDirty(true); }}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={worker ? 'Full address' : 'Street / locality'} htmlFor="pf-address" required error={errors.address}>
              <input id="pf-address" className="input" autoComplete="street-address" maxLength={200} value={values.address} onChange={(e) => set('address', e.target.value)} />
            </FormField>
            <FormField label="Landmark (optional)" htmlFor="pf-landmark">
              <input id="pf-landmark" className="input" maxLength={100} value={values.landmark} onChange={(e) => set('landmark', e.target.value)} />
            </FormField>
          </div>
          <p className="text-xs text-slate-500">The exact address is for our team only. Visitors see the area, district and landmark.</p>
        </div>
      </section>

      {/* 3. Photos */}
      <section aria-label="Photos" className="border-t border-navy-100 pt-10">
        <SectionTitle n={3} title="Photos" hint="Clear, bright photos of the front, inside and surroundings. The first photo is the cover." />
        <ImageUploader
          endpoint={worker ? '/api/worker/upload-url' : '/api/sale-requests'}
          draftKey={draftKey}
          images={images}
          setImages={setImages}
          onChange={() => { clearErrors('images'); setDirty(true); }}
          error={errors.images}
          max={MAX_IMAGES}
        />
      </section>

      {/* 4. Owner / contact */}
      <section aria-label={worker ? 'Owner details' : 'Your contact details'} className="border-t border-navy-100 pt-10">
        <SectionTitle n={4} title={worker ? 'Owner details' : 'Your contact details'} hint={worker ? undefined : 'We will call you to verify. Your number is never shown to buyers.'} />
        <OwnerFields
          mode={mode}
          values={{ ownerName: values.ownerName, ownerPhone: values.ownerPhone, ownerEmail: values.ownerEmail }}
          errors={errors}
          onChange={(key, val) => set(key, val)}
          saved={ownerSaved}
          masked={ownerMask}
        />
      </section>

      {/* Customer consent + honeypot */}
      {!worker ? (
        <>
          <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden="true">
            <label>Website<input type="text" tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => set('website', e.target.value)} /></label>
          </div>
          <div>
            <label className="flex items-start gap-3 text-sm text-slate-600">
              <input id="pf-consent" type="checkbox" className="mt-1 h-4 w-4 rounded border-navy-200 accent-navy-900" checked={values.consent} onChange={(e) => set('consent', e.target.checked)} />
              <span>I agree that Prime Estates may contact me and publish this listing after it is reviewed and approved.</span>
            </label>
            {errors.consent ? <p className="field-error" role="alert">{errors.consent}</p> : null}
          </div>
        </>
      ) : null}

      {serverError ? <p className="rounded-xl bg-coral-500/10 px-4 py-3 text-sm text-coral-600" role="alert">{serverError}</p> : null}

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-3 border-t border-navy-100 pt-6">
        {worker ? (
          <>
            <button type="button" onClick={() => send('draft')} disabled={!!busy} className="btn-outline">
              {busy === 'draft' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save draft
            </button>
            <button type="button" onClick={() => send('submit')} disabled={!!busy} className="btn-gold">
              {busy === 'submit' ? (<><Loader2 className="h-4 w-4 animate-spin" /> Submitting...</>) : (<><Send className="h-4 w-4" /> Submit for approval</>)}
            </button>
            <p className="w-full text-xs text-slate-500 sm:ml-2 sm:w-auto">
              {recordId ? <>Editing <strong className="text-navy-900">{recordId}</strong>. </> : null}
              Drafts can be finished later. After you submit, only the CEO can change the status.
            </p>
          </>
        ) : (
          <button type="submit" disabled={!!busy} className="btn-gold w-full sm:w-auto">
            {busy ? (<><Loader2 className="h-4 w-4 animate-spin" /> Submitting...</>) : 'Submit for CEO review'}
          </button>
        )}
        {dirty && worker ? <span className="text-xs font-medium text-gold-700">Unsaved changes</span> : null}
      </div>
    </form>
  );
}