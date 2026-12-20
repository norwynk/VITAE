import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async () => {
  vi.resetModules();
  return {
    robots: (await import('../src/app/robots')).default,
    sitemap: (await import('../src/app/sitemap')).default,
    config: await import('../src/config'),
  };
};

describe('search engines', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('stays out of Google until the live site has its own domain', async () => {
    vi.stubEnv('NEXT_PUBLIC_DATA_MODE', 'live');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    const { robots, config } = await load();
    expect(config.indexable()).toBe(false);
    expect(robots().rules).toEqual({ userAgent: '*', disallow: '/' });
  });

  it('demo builds are never indexed, whatever the address', async () => {
    vi.stubEnv('NEXT_PUBLIC_DATA_MODE', 'demo');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.prick.co.za');
    expect((await load()).config.indexable()).toBe(false);
  });

  it('with a domain: public pages are crawlable, private ones are not, and no treatment page is listed', async () => {
    vi.stubEnv('NEXT_PUBLIC_DATA_MODE', 'live');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.prick.co.za/');
    const { robots, sitemap, config } = await load();
    expect(config.indexable()).toBe(true);
    const r = robots();
    expect(r.sitemap).toBe('https://www.prick.co.za/sitemap.xml');
    // Private pages are left crawlable so Google can see their noindex tag; only the API is blocked.
    expect(r.rules).toMatchObject({ allow: '/', disallow: ['/api/'] });
    const urls = sitemap().map((u) => u.url);
    expect(urls).toContain('https://www.prick.co.za/men');
    expect(urls).toEqual(expect.arrayContaining(['https://www.prick.co.za/happy-hormones', 'https://www.prick.co.za/just-the-tip']));
    expect(urls.some((u) => /\/(app|start|shop|pens|find-your-prick)/.test(u))).toBe(false);
  });

  it.each(['src/app/app/page.tsx', 'src/app/start/page.tsx', 'src/app/happy-hormones/start/page.tsx', 'src/app/shop/page.tsx', 'src/app/find-your-prick/page.tsx', 'src/app/pens/[slug]/page.tsx'])(
    '%s tells search engines not to index it',
    (file) => {
      expect(readFileSync(file, 'utf8')).toMatch(/robots: \{ index: false/);
    },
  );
});
