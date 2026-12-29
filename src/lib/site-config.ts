
/**
 * Prime Estates — central website configuration.
 */

export const SITE = {
  name: 'Prime Estates',

  url: 'http://localhost:3000',

  tagline: 'Find Your Place. Build Your Future.',

  description:
    'Prime Estates helps customers buy, sell and explore residential, commercial and investment properties.',

  founded: 2008,

  logo: {
    default: '/logo/logo.png',
    light: '/logo/logo-white.png',
    icon: '/logo/logo-icon.png',
  },

  contact: {
    phones: ['9486122022', '9791455877'],
    whatsapp: '9791455877',

    email: 'primeestates777@gmail.com',

    emails: [
      'primeestates777@gmail.com',
      'sreekumar747@hotmail.com',
    ],

    hours: 'Monday to Saturday, 9:00 AM – 6:00 PM',

    address: {
      line1: '17 Jaya Enclave',
      area: 'Kovaipudur',
      city: 'Coimbatore',
      state: 'Tamil Nadu',
      pincode: '641042',
      country: 'India',
    },
  },

  ceo: {
    name: 'Sreekumar',
    title: 'Chief Executive Officer',
    photo: '/images/ceo/sreekumar.jpg',
  },

  social: {
    facebook: '',
    instagram: '',
    linkedin: '',
    youtube: '',
  },
} as const;

/**
 * Client logos shown on the homepage and About page.
 */

export type Client = {
  name: string;
  logo: string;
};

export const CLIENTS: Client[] = [
  {
    name: 'Hi-Tech Solar',
    logo: '/images/clients/hi-tech-solar.png',
  },
  {
    name: 'UMS Group',
    logo: '/images/clients/ums-group.png',
  },
  {
    name: 'BAMBINO',
    logo: '/images/clients/bambino.png',
  },
  {
    name: 'MIDAS SAFETY',
    logo: '/images/clients/midas-safety.png',
  },
  {
    name: 'DEV Solar',
    logo: '/images/clients/dev-solar.png',
  },
  {
    name: 'UNIVERSAL ENGINEERING',
    logo: '/images/clients/universal-engineering.png',
  },
];

/**
 * Default Extra Service banner content.
 * The CEO can update these values from the dashboard.
 */

export const EXTRA_SERVICE_DEFAULT = {
  title: 'Explore Our Services',

  content:
    'Discover additional services and opportunities with Prime Estates.',

  buttonText: 'Learn More',

  url: 'https://example.com',

  isActive: false,
};

/**
 * Returns the complete office address.
 */

export function fullAddress(): string {
  const address = SITE.contact.address;

  return [
    address.line1,
    address.area,
    address.city,
    address.state,
    address.pincode,
    address.country,
  ]
    .filter((part) => part.trim().length > 0)
    .join(', ');
}

/**
 * Creates a Google Maps search URL from the office address.
 */

export function mapsLink(): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    fullAddress()
  )}`;
}

/**
 * Calculates the number of years since the company was founded.
 */

export function yearsInBusiness(): number {
  return Math.max(0, new Date().getFullYear() - SITE.founded);
}