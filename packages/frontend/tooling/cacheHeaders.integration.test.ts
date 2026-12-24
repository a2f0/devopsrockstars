import {expect, test} from 'bun:test';
import {mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {frontendRoot, writeFrontendBuild} from './build';

const forever = 'public, max-age=31536000, immutable';
const revalidate = 'public, no-cache, must-revalidate';

// Serves a finished build from local workerd with the site's own Wrangler
// configuration, so Cloudflare's code applies the _headers rules.
async function serveBuild(site: string, persistence: string) {
  const reservation = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response(),
  });
  const {url} = reservation;
  reservation.stop(true);
  const worker = Bun.spawn(
    [
      process.execPath,
      'run',
      '--no-orphans',
      '--bun',
      'wrangler',
      'dev',
      '--env',
      'prod',
      '--local',
      '--assets',
      site,
      '--port',
      String(url.port),
      '--inspector-port',
      '0',
      '--persist-to',
      persistence,
      '--log-level',
      'error',
    ],
    {
      cwd: frontendRoot,
      env: {...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false'},
      stdout: 'ignore',
      stderr: 'pipe',
    }
  );
  const diagnostics = new Response(worker.stderr).text();
  const stop = async () => {
    worker.kill('SIGTERM');
    const forceStop = setTimeout(() => worker.kill('SIGKILL'), 5000);
    await worker.exited;
    clearTimeout(forceStop);
  };
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (worker.exitCode !== null) throw new Error(await diagnostics);
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(750)});
      if (response.status === 200) return {url, stop};
    } catch {
      /* The runtime is still starting. */
    }
    await Bun.sleep(100);
  }
  await stop();
  throw new Error(`The local site did not start: ${await diagnostics}`);
}

test('only files in the release are cached for a year, never a missing one', async () => {
  const temporary = await mkdtemp(path.join(tmpdir(), 'site-headers-test-'));
  const site = path.join(temporary, 'site');
  try {
    await writeFrontendBuild(
      {environment: 'production'},
      path.join(temporary, 'maps'),
      site
    );
    const files = (
      await readdir(site, {recursive: true, withFileTypes: true})
    ).flatMap(entry =>
      entry.isFile()
        ? [
            `/${path.relative(site, path.join(entry.parentPath, entry.name)).split(path.sep).join('/')}`,
          ]
        : []
    );
    const hashed = files.filter(file => file.startsWith('/assets/'));
    expect(hashed.length).toBeGreaterThan(1);
    const {url, stop} = await serveBuild(site, path.join(temporary, 'state'));
    const cacheControl = async (pathname: string, status: number) => {
      const response = await fetch(new URL(pathname, url));
      await response.arrayBuffer();
      expect([pathname, response.status]).toEqual([pathname, status]);
      return response.headers.get('Cache-Control');
    };
    try {
      for (const file of hashed)
        expect([file, await cacheControl(file, 200)]).toEqual([file, forever]);
      // While a release reaches Cloudflare's servers, one that is still on the
      // other release answers 404. Nothing may keep that answer.
      for (const missing of [
        '/assets/chunk-00000000.js',
        '/assets/index-00000000.js',
        '/assets/chunk-00000000.js?retry=1',
      ])
        expect([missing, await cacheControl(missing, 404)]).toEqual([
          missing,
          'no-store',
        ]);
      // Opening a missing file directly, or asking again with the ETag of a 404
      // that the browser kept, must not bring the year-long rule back.
      const missing = new URL('/assets/chunk-00000000.js', url);
      const opened = await fetch(missing, {
        headers: {'Sec-Fetch-Mode': 'navigate'},
      });
      await opened.arrayBuffer();
      expect(opened.status).toBe(404);
      expect(opened.headers.get('Cache-Control')).toBe('no-store');
      const etag = opened.headers.get('ETag');
      if (!etag) throw new Error('The 404 page has no ETag to ask again with.');
      const again = await fetch(missing, {headers: {'If-None-Match': etag}});
      await again.arrayBuffer();
      expect(again.status).toBe(304);
      expect(again.headers.get('Cache-Control')).toBe('no-store');
      // Every other URL keeps its name between releases, so found or missing it
      // is checked again each time.
      for (const file of files.filter(name => /\.(?:js|css|svg)$/u.test(name)))
        if (!hashed.includes(file))
          expect([file, await cacheControl(file, 200)]).toEqual([
            file,
            revalidate,
          ]);
      for (const missing of [
        '/static/skyline/missing.js',
        '/static/skyline/vendor/three-r0.js',
        '/static/missing.svg',
        '/missing',
      ])
        expect([missing, await cacheControl(missing, 404)]).toEqual([
          missing,
          revalidate,
        ]);
    } finally {
      await stop();
    }
  } finally {
    await rm(temporary, {recursive: true, force: true});
  }
}, 90000);
