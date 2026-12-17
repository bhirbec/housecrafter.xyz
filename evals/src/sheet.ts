// Lays screenshots out on one labelled contact sheet: `npm run sheet -- --out sheet.png [--columns 3] [--width 640] a.png b.png ...`.
// A file argument may be `label=path` to caption it with something other than its name.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { chromium } from 'playwright';

export async function sheet(items: { label: string; path: string }[], out: string, columns = 3, width = 640): Promise<void> {
  const cells = items
    .map(({ label, path }) => `<figure><img src="data:image/png;base64,${readFileSync(path).toString('base64')}"><figcaption>${label.replace(/[<&]/g, '')}</figcaption></figure>`)
    .join('');
  const html = `<style>body{margin:0;background:#fff;font:14px system-ui}main{display:grid;grid-template-columns:repeat(${columns},${width}px);gap:6px;padding:6px;width:max-content}
figure{margin:0}img{width:${width}px;display:block}figcaption{padding:3px 2px 6px}</style><main>${cells}</main>`;
  const context = await chromium.launchPersistentContext(process.env.EVAL_BROWSER_PROFILE ?? mkdtempSync(join(tmpdir(), 'housecrafter-eval-')), { headless: true });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.setContent(html);
    await page.locator('main').screenshot({ path: out });
  } finally {
    await context.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const take = (flag: string) => {
    const i = args.indexOf(flag);
    return i < 0 ? undefined : args.splice(i, 2)[1];
  };
  const out = take('--out');
  const columns = Number(take('--columns') ?? 3);
  const width = Number(take('--width') ?? 640);
  if (!out || args.length === 0) throw new Error('usage: npm run sheet -- --out <sheet.png> [--columns n] [--width px] [label=]<image.png>...');
  const items = args.map((a) => {
    const eq = a.indexOf('=');
    return eq > 0 ? { label: a.slice(0, eq), path: a.slice(eq + 1) } : { label: basename(a, '.png'), path: a };
  });
  await sheet(items, out, columns, width);
  console.log(`wrote ${out}`);
}
