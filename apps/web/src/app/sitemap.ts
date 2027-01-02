import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = 'https://xtra-cash.com';
  return ['/', '/personal-loan', '/payday/enquire', '/contact', '/media', '/install', '/privacy', '/terms'].map(path => ({
    url: new URL(path, base).toString(),
    changeFrequency: path === '/' ? 'weekly' : 'monthly',
    priority: path === '/' ? 1 : path === '/personal-loan' || path === '/payday/enquire' ? 0.8 : 0.4,
  }));
}
