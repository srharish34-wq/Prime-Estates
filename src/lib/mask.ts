/**
 * Hides a phone number except its last 4 digits: 9876543210 becomes ******3210.
 * This is the ONLY form of an owner's phone that workers ever receive. It is made on the server and stored
 * on the property as `ownerPhoneMasked`, so no worker page ever needs to read the real number.
 * Accepts "+91 98765 43210", "09876543210" and so on (the last 10 digits are used).
 */
export function maskPhone(phone: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '').slice(-10);
  if (digits.length < 4) return '******'; // too short to show anything safely
  return `******${digits.slice(-4)}`;
}