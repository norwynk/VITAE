/**
 * PRICK's two owners, who take every Pillow Talk. Photos are the same ones as the About page.
 * `crop` picks one face out of a shared photo: the box (in image pixels) to show in a round avatar.
 */
export interface Owner {
  key: 'kylee' | 'norwyn';
  name: string;
  short: string;
  role: string;
  photo: string;
  width: number;
  height: number;
  crop: { x: number; y: number; size: number };
}

export const OWNERS: Owner[] = [
  {
    key: 'kylee',
    name: 'Dr Kylee Montgomerie',
    short: 'Dr Kylee',
    role: 'Co-founder',
    photo: '/team/kylee-montgomerie.png',
    width: 494,
    height: 1172,
    crop: { x: 90, y: 40, size: 330 },
  },
  {
    key: 'norwyn',
    name: 'Norwyn K',
    short: 'Norwyn',
    role: 'Co-founder',
    photo: '/team/founders.jpg',
    width: 1672,
    height: 941,
    crop: { x: 830, y: 70, size: 360 },
  },
];

/** The owner a Pillow Talk time belongs to, from the name on it. */
export function ownerFor(name: string | undefined): Owner | undefined {
  const n = (name ?? '').toLowerCase();
  return OWNERS.find((o) => n.includes(o.key));
}

/** How Pillow Talk happens. One place to change it. */
export const PILLOW_TALK_HOW = 'a WhatsApp video call, so they can show you how it’s done';
/** Until payments are connected, the owners send a payment link. One place to change it. */
export const TIP_PAYMENT_NOTE = 'We’ll send you a link to pay your R399 before your call.';
