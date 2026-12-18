import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const EUROZONE_COUNTRIES = new Set([
  'PT', 'ES', 'FR', 'DE', 'IT', 'NL', 'BE', 'AT', 'IE', 'FI',
  'GR', 'LU', 'MT', 'CY', 'EE', 'LV', 'LT', 'SK', 'SI', 'HR',
]);

const DDI_BY_COUNTRY: Record<string, string> = {
  MZ: '+258',
  PT: '+351',
  ES: '+34',
  US: '+1',
  CA: '+1',
  BR: '+55',
  AO: '+244',
  GB: '+44',
  FR: '+33',
  DE: '+49',
  ZA: '+27',
};

export async function GET(request: NextRequest) {
  const rawCountry =
    request.headers.get('x-vercel-ip-country') ||
    request.headers.get('cf-ipcountry') ||
    'MZ';
  const country = rawCountry.trim().toUpperCase().slice(0, 2) || 'MZ';
  const isMozambique = country === 'MZ';
  const isEurozone = EUROZONE_COUNTRIES.has(country);

  const suggestedCurrency: 'MZN' | 'EUR' | 'USD' = isMozambique
    ? 'MZN'
    : isEurozone
    ? 'EUR'
    : 'USD';

  const suggestedLanguage: 'pt' | 'en' =
    country === 'MZ' || country === 'PT' || country === 'BR' || country === 'AO' || country === 'CV' || country === 'GW' || country === 'ST' || country === 'TL'
      ? 'pt'
      : 'en';

  const suggestedDdi = DDI_BY_COUNTRY[country] || '+258';

  return NextResponse.json(
    {
      country,
      isMozambique,
      isInternational: !isMozambique,
      suggestedCurrency,
      suggestedLanguage,
      suggestedDdi,
    },
    {
      headers: {
        'Cache-Control': 'private, no-store',
      },
    }
  );
}
