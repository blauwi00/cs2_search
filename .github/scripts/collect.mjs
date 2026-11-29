// Legacy entry point; canonical source: collector/collect.mjs.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
const canonical = new URL('../../collector/collect.mjs', import.meta.url);
if (existsSync(canonical)) { await import(canonical.href); }
else if (process.env.STEAM_ONLY === '1') {
  const files = ["collect.mjs","caseev.mjs","catalogtokens.mjs","collections.mjs","extranews.mjs","inspect.mjs","marketweek.mjs","newsscore.mjs","patchnotes.mjs","reellog.mjs","snapshot.mjs"];
  const folder = new URL('./.collector/', import.meta.url);
  mkdirSync(folder, { recursive: true });
  for (const name of files) {
    const target = new URL(name, folder);
    try {
      const response = await fetch('https://raw.githubusercontent.com/blauwi00/cs2_search/main/collector/' + name, { headers: { 'Cache-Control': 'no-cache' } });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const source = await response.text();
      if (!source.trim()) throw new Error('empty source');
      writeFileSync(target, source);
    } catch (error) { if (!existsSync(target)) throw error; }
  }
  await import(new URL('collect.mjs', folder).href);
} else { throw new Error('collector/collect.mjs not found'); }
