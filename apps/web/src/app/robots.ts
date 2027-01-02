import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/app/', '/admin/', '/auth/', '/team/', '/lender/', '/affiliate/', '/offers/', '/business-intake/', '/lender-invite/', '/merchant-claim/', '/scanqr/'] },
    sitemap: 'https://xtra-cash.com/sitemap.xml',
    host: 'https://xtra-cash.com',
  };
}
