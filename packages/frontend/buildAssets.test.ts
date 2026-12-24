import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  headersFile,
  homeSkylineBoot,
  pageDocument,
  pageFile,
  pageHead,
  robotsTxt,
  sitemapXml,
} from './buildAssets';
import {pageUrl} from './src/pageHead';
import {disabledFeatureFlags, enabledFeatureFlags} from './src/featureFlags';
import {notFoundPage, type Page, pageTitle, sitePages} from './src/pages';
import {storeRoutes} from './src/routes';

const production = 'production';
const staging = 'staging';
const productionPages = sitePages(disabledFeatureFlags);
const allPages = sitePages(enabledFeatureFlags);

function page(path: string) {
  const found = allPages.find(candidate => candidate.path === path);
  assert.ok(found, path);
  return found;
}

function tagContent(head: string, attribute: string, name: string) {
  return head.match(
    new RegExp(`<meta ${attribute}="${name}" content="([^"]*)" />`, 'u')
  )?.[1];
}

const bundles = ['/assets/index-a1b2c3d4.js', '/assets/chunk-e5f6a7b8.js'];

test('production invites crawlers everywhere but the admin and skyline viewer copies', () => {
  assert.equal(
    robotsTxt(production),
    'User-agent: *\nAllow: /\n\nSitemap: https://devopsrockstars.com/sitemap.xml\n'
  );
  const rules = headersFile(production, bundles).trimEnd().split('\n\n');
  assert.doesNotMatch(rules[0] ?? '', /X-Robots-Tag/u);
  // The skyline package's viewer pages and assets, copied to /static/skyline/,
  // follow the package's own host, which keeps them all out of search.
  const noindexRules = [
    '/admin',
    '/admin/*',
    '/static/skyline',
    '/static/skyline/*',
  ];
  for (const path of noindexRules)
    assert.ok(
      rules.includes(`${path}\n  X-Robots-Tag: noindex, nofollow`),
      path
    );
  // Rules for other patterns merge with /*; a second /* would replace it.
  assert.equal(rules.filter(rule => rule.startsWith('/*\n')).length, 1);
  assert.equal(
    rules.filter(rule => rule.includes('X-Robots-Tag')).length,
    noindexRules.length
  );
});

test('staging refuses indexing in the document and headers but stays crawlable', () => {
  // Blocking the crawl would hide the noindex from crawlers.
  assert.equal(robotsTxt(staging), 'User-agent: *\nAllow: /\n');
  assert.match(
    headersFile(staging, bundles),
    /^ {2}X-Robots-Tag: noindex, nofollow$/mu
  );
  // Only the /* rule: a second matching rule would send the header twice.
  assert.equal(
    headersFile(staging, bundles).match(/X-Robots-Tag/gu)?.length,
    1
  );
  for (const candidate of [...allPages, notFoundPage]) {
    const head = pageHead(candidate, staging);
    assert.equal(
      tagContent(head, 'name', 'robots'),
      'noindex, nofollow',
      candidate.path
    );
    // A noindexed page never names a URL.
    assert.doesNotMatch(
      head,
      /rel="canonical"|property="og:|ld\+json|https:/u,
      candidate.path
    );
  }
  assert.equal(
    tagContent(pageHead(page('/'), staging), 'name', 'description'),
    page('/').description
  );
});

test('production pages carry their canonical URL and social cards', () => {
  for (const [path, url] of [
    ['/', 'https://devopsrockstars.com/'],
    ['/company', 'https://devopsrockstars.com/company'],
  ] as const) {
    const candidate = page(path);
    const head = pageHead(candidate, production);
    assert.equal(pageUrl(candidate), url);
    assert.ok(head.includes(`<link rel="canonical" href="${url}" />`), path);
    assert.equal(tagContent(head, 'name', 'robots'), undefined, path);
    assert.equal(
      head.match(/<title>([^<]*)<\/title>/u)?.[1],
      pageTitle(candidate)
    );
    assert.equal(
      tagContent(head, 'name', 'description'),
      candidate.description
    );
    assert.equal(tagContent(head, 'property', 'og:url'), url);
    assert.equal(tagContent(head, 'property', 'og:title'), candidate.name);
    assert.equal(
      tagContent(head, 'property', 'og:site_name'),
      'DevOpsRockstars'
    );
    assert.equal(
      tagContent(head, 'name', 'twitter:card'),
      'summary_large_image'
    );
    assert.equal(
      tagContent(head, 'property', 'og:image'),
      'https://devopsrockstars.com/og-image.png'
    );
    assert.equal(tagContent(head, 'property', 'og:image:width'), '1200');
    assert.equal(tagContent(head, 'property', 'og:image:height'), '630');
    assert.ok(tagContent(head, 'property', 'og:image:alt'));
  }
});

test('the home page describes the site and its publisher as JSON-LD', () => {
  const scripts = [
    ...pageHead(page('/'), production).matchAll(
      /<script type="application\/ld\+json">(.*?)<\/script>/gu
    ),
  ];
  assert.equal(scripts.length, 1);
  const data = JSON.parse(scripts[0]?.[1] ?? '');
  assert.deepEqual(
    data['@graph'].map((node: {'@type': string}) => node['@type']),
    ['Organization', 'WebSite']
  );
  assert.equal(data['@graph'][0].name, 'DevOpsRockstars');
  assert.match(data['@graph'][0].description, /DevOps consulting/u);
  assert.equal(data['@graph'][0].email, 'info@devopsrockstars.com');
  assert.doesNotMatch(
    pageHead(page('/company'), production),
    /application\/ld\+json/u
  );
});

test('private and transactional pages are never indexed', () => {
  for (const candidate of [
    ...allPages.filter(({indexable}) => !indexable),
    notFoundPage,
  ]) {
    const head = pageHead(candidate, production);
    assert.equal(
      tagContent(head, 'name', 'robots'),
      'noindex, nofollow',
      candidate.path
    );
    assert.doesNotMatch(head, /rel="canonical"|property="og:|ld\+json/u);
  }
  for (const path of [
    '/admin',
    '/admin/orders',
    '/admin/alerts',
    '/admin/account',
    '/store/checkout',
    '/store/receipt',
  ])
    assert.equal(page(path).indexable, false, path);
});

test('indexable page titles and descriptions are unique and sized for results', () => {
  const indexable = productionPages.filter(({indexable}) => indexable);
  assert.deepEqual(
    indexable.map(({path}) => path),
    ['/', '/company']
  );
  assert.equal(new Set(indexable.map(pageTitle)).size, indexable.length);
  assert.equal(
    new Set(indexable.map(({description}) => description)).size,
    indexable.length
  );
  for (const candidate of indexable) {
    const title = pageTitle(candidate);
    assert.ok(title.length > 0 && title.length <= 60, title);
    if (candidate.path === '/') assert.equal(title, 'DevOpsRockstars');
    else assert.ok(title.endsWith(' | DevOpsRockstars'), title);
    const length = candidate.description?.length ?? 0;
    assert.ok(length > 0 && length <= 160, candidate.path);
  }
});

test('the pages cover every route the router registers', () => {
  const paths = (pages: readonly Page[]) => pages.map(({path}) => path);
  assert.deepEqual(
    paths(productionPages).filter(path => !path.startsWith('/admin')),
    ['/', '/company']
  );
  assert.ok(paths(allPages).includes('/search'));
  for (const route of storeRoutes) assert.ok(paths(allPages).includes(route));
  assert.deepEqual([...allPages, notFoundPage].map(pageFile), [
    '/index.html',
    '/company.html',
    '/search.html',
    '/store.html',
    '/store/checkout.html',
    '/store/receipt.html',
    '/admin.html',
    '/admin/orders.html',
    '/admin/alerts.html',
    '/admin/account.html',
    '/404.html',
  ]);
});

test('the sitemap lists only indexable canonical URLs', () => {
  assert.equal(
    sitemapXml(productionPages),
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      '  <url><loc>https://devopsrockstars.com/</loc></url>',
      '  <url><loc>https://devopsrockstars.com/company</loc></url>',
      '</urlset>',
      '',
    ].join('\n')
  );
  assert.doesNotMatch(sitemapXml(allPages), /admin|checkout|receipt/u);
});

test('only the named bundles are cached for a year', () => {
  for (const environment of [production, staging] as const) {
    const rules = headersFile(environment, bundles).trimEnd().split('\n\n');
    assert.match(
      rules[0] ?? '',
      /^\/\*\n {2}Cache-Control: public, no-cache, must-revalidate$/mu
    );
    assert.ok(
      rules.includes('/assets/*\n  ! Cache-Control\n  Cache-Control: no-store')
    );
    assert.deepEqual(
      rules.filter(rule => rule.includes('immutable')),
      bundles.map(
        url =>
          `${url}\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable`
      )
    );
  }
});

test('more header rules than Cloudflare reads fail the build', () => {
  const many = Array.from({length: 100}, (_, i) => `/assets/chunk-${i}.js`);
  assert.throws(() => headersFile(staging, many), /102 rules/u);
});

test('only Home preloads the skyline viewer and paints its silhouette before scripts', async () => {
  const home = await homeSkylineBoot(page('/'));
  const preloads = [...home.head.matchAll(/<link ([^>]*)>/gu)].map(
    match => match[1] ?? ''
  );
  assert.ok(
    preloads.includes(
      'rel="modulepreload" href="/static/skyline/skyline-viewer.js"'
    )
  );
  assert.ok(
    preloads.includes(
      'rel="preload" href="/static/skyline/skyline-3d.html" as="fetch" crossorigin="anonymous"'
    )
  );
  // The page shares its own three.js, so the assets' engine copy never loads.
  // Its small loader does, which proves these names still match the release.
  assert.ok(
    preloads.some(link => /\/vendor\/three-r\d+\.js"/u.test(link)),
    'Home must preload the engine loader'
  );
  assert.ok(
    preloads.every(link => !/three-r\d+\.bundle\.js/u.test(link)),
    'Home must not preload the vendored engine'
  );
  assert.match(
    home.head,
    /<noscript><style>#skyline-placeholder\{display:none\}<\/style><\/noscript>/u
  );
  assert.match(
    home.body,
    /^<div id="skyline-placeholder" style="position:fixed;inset:0;width:100%;height:100vh;height:100dvh;z-index:-1337"><div [^>]*><template shadowrootmode="open">/u
  );
  // Decoration only: the viewer's region is what assistive technology reads.
  assert.match(home.body, /^<div [^>]*><div [^>]*aria-hidden="true"[^>]*>/u);
  for (const other of [...allPages, notFoundPage].filter(
    candidate => candidate.path !== '/'
  )) {
    assert.deepEqual(await homeSkylineBoot(other), {head: '', body: ''});
  }
});

test('fills the application shell and fails on a missing marker', () => {
  const shell =
    '<html><head><title>x</title></head><body><div id="app"></div></body></html>';
  assert.equal(
    pageDocument(shell, '<meta />\n', '<p>boot</p>\n'),
    '<html><head><title>x</title><meta />\n</head><body>\n<p>boot</p>\n<div id="app"></div></body></html>'
  );
  // Replacement text is inserted literally, never read as a `$&` pattern.
  assert.match(pageDocument(shell, '$&', ''), /<\/title>\$&<\/head>/u);
  for (const broken of [
    shell.replace('</head>', ''),
    shell.replace('<body>', '<body class="dark">'),
    shell.replace('<body>', '<body><body>'),
  ])
    assert.throws(
      () => pageDocument(broken, '', ''),
      /index\.html must contain exactly one/u
    );
});
