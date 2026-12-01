import type { Metadata } from 'next';
import { SITE_URL } from '@/lib/siteConfig';

export function buildDomainToolMetadata(params: {
  path: string;
  title: string;
  description: string;
  keywords: string[];
}): Metadata {
  const url = `${SITE_URL}${params.path}`;
  return {
    title: params.title,
    description: params.description,
    keywords: params.keywords,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      locale: 'pt_MZ',
      url,
      title: params.title,
      description: params.description,
      images: [
        {
          url: `${SITE_URL}/servidores-banner.png`,
          width: 1200,
          height: 630,
          alt: params.title,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: params.title,
      description: params.description,
      images: [`${SITE_URL}/servidores-banner.png`],
    },
  };
}
