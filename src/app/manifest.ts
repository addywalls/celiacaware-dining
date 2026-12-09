import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'CeliacAware Dining — SF Bay Area',
    short_name: 'CeliacAware',
    description:
      'Conservative celiac cross-contact triage and dining guide for the San Francisco Bay Area.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0f172a',
    theme_color: '#111827',
    icons: [
      {
        src: '/favicon.ico',
        sizes: '32x32',
        type: 'image/x-icon',
      },
      {
        src: '/icon-192x192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/icon-512x512.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
