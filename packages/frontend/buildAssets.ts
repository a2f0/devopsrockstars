import {skylineBootMarkup, skylinePreloadLinks} from '@a2f0/skyline/build';
import type {SiteEnvironment} from './src/environment';
import {pageHeadTags, pageUrl} from './src/pageHead';
import {type Page, siteOrigin} from './src/pages';
import {
  skylineAssetsUrl,
  skylineFrameStyle,
  skylinePlaceholderId,
  skylineTheme,
} from './src/skylineBoot';

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// Workers Static Assets' default html_handling serves company.html at
// /company and redirects /company/ to it.
export function pageFile(page: Page) {
  return page.path === '/' ? '/index.html' : `${page.path}.html`;
}

// The same tags the application applies on navigation, as HTML for the
// prerendered documents.
export function pageHead(page: Page, environment: SiteEnvironment) {
  return pageHeadTags(page, environment)
    .map(({name, attributes, text}) => {
      const attributeList = Object.entries(attributes)
        .map(([key, value]) => ` ${key}="${escapeHtml(value)}"`)
        .join('');
      if (name === 'meta' || name === 'link')
        return `<${name}${attributeList} />`;
      // Structured data is JSON, so only an early end tag needs escaping.
      const content =
        name === 'script'
          ? (text ?? '').replaceAll('<', '\\u003c')
          : escapeHtml(text ?? '');
      return `<${name}${attributeList}>${content}</${name}>`;
    })
    .join('\n');
}

export function robotsTxt(environment: SiteEnvironment) {
  // Staging must stay crawlable: a crawler that may not fetch a page never
  // sees its noindex, and could still list the bare URL from links.
  return environment === 'production'
    ? `User-agent: *\nAllow: /\n\nSitemap: ${siteOrigin}/sitemap.xml\n`
    : 'User-agent: *\nAllow: /\n';
}

// Production only: staging never offers its pages to search engines.
export function sitemapXml(pages: readonly Page[]) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages
      .filter(page => page.indexable)
      .map(page => `  <url><loc>${escapeHtml(pageUrl(page))}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
}

// Production paths that stay out of search results, on top of any robots
// meta tag in their documents: the admin, and the @a2f0/skyline viewer pages
// and assets the build copies to /static/skyline/, which the package keeps
// out of search on its own host. Naming each path bare and with /* also
// covers the trailing-slash redirects between the two forms.
const productionNoindexPaths = [
  '/admin',
  '/admin/*',
  '/static/skyline',
  '/static/skyline/*',
] as const;

// Cloudflare ignores rules past this many instead of failing the deployment.
const maxHeaderRules = 100;

// Cloudflare Workers Static Assets reads this file from the build root.
// Everything but the content-hashed bundles has to revalidate, because those
// asset URLs stay the same when their contents change. A request receives
// the headers of every rule that matches it, so these rules add X-Robots-Tag
// to the /* headers; a second /* rule would replace the first instead.
//
// Rules match the URL, not the status. Each bundle is therefore named, and any
// other /assets/ URL is a miss that nothing may store: for a moment after a
// deployment, servers still on the other release answer 404 for its bundles,
// and a browser that kept that answer would stay broken until the next one.
export function headersFile(
  environment: SiteEnvironment,
  bundles: readonly string[]
) {
  const rules = [
    '/*',
    '  Cache-Control: public, no-cache, must-revalidate',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  X-Content-Type-Options: nosniff',
    ...(environment === 'production'
      ? []
      : ['  X-Robots-Tag: noindex, nofollow']),
    '',
    '/assets/*',
    '  ! Cache-Control',
    '  Cache-Control: no-store',
    '',
    ...bundles.flatMap(url => [
      url,
      '  ! Cache-Control',
      '  Cache-Control: public, max-age=31536000, immutable',
      '',
    ]),
    // Staging already refuses crawlers everywhere, and repeating the header
    // there would send it twice.
    ...(environment === 'production'
      ? productionNoindexPaths.flatMap(path => [
          path,
          '  X-Robots-Tag: noindex, nofollow',
          '',
        ])
      : []),
  ];
  const count = rules.filter(line => line.startsWith('/')).length;
  if (count > maxHeaderRules)
    throw new Error(
      `_headers needs ${count} rules; Cloudflare reads only ${maxHeaderRules}`
    );
  return rules.join('\n');
}

/**
 * Fills the application shell with a page's head tags and leading body
 * markup. A shell without exactly one of each marker fails the build rather
 * than silently publishing pages without their metadata or scripts.
 */
export function pageDocument(template: string, head: string, body: string) {
  for (const marker of ['</head>', '<body>'])
    if (template.split(marker).length !== 2)
      throw new Error(`index.html must contain exactly one ${marker}`);
  return template
    .replace('</head>', () => `${head}</head>`)
    .replace('<body>', () => `<body>\n${body}`);
}

/**
 * Home mounts the skyline as soon as the application runs, so its document
 * starts the viewer's downloads alongside the application's own code and
 * paints the package's loading silhouette before any script runs, placed like
 * the viewer's frame. Without scripts the silhouette would never resolve, so
 * it is hidden. Other pages mount the skyline later, if at all, and leave both
 * out: an unused preload only earns a console warning.
 */
export async function homeSkylineBoot(page: Page) {
  if (page.path !== '/') return {head: '', body: ''};
  const preloads = await skylinePreloadLinks(skylineAssetsUrl, {three: true});
  return {
    head: `${preloads}\n<noscript><style>#${skylinePlaceholderId}{display:none}</style></noscript>\n`,
    body: `<div id="${skylinePlaceholderId}" style="${skylineFrameStyle}">${skylineBootMarkup({theme: skylineTheme})}</div>\n`,
  };
}
