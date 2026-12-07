// ビルド後に、週ごとの共有用ページ・robots.txt・sitemap.xml を書き出す。
// 週ごとのページは中身は同じアプリで、<head> のタイトルとカード画像だけがその週のものになる。
// カード画像は public/ogp-YYYY-MM-DD.png があればそれを、なければいちばん新しいものを使う。
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';

const SITE = 'https://youxiangt651-tech.github.io/bunko-shiori/';
const dist = new URL('../dist/', import.meta.url);
const html = readFileSync(new URL('index.html', dist), 'utf8');
const weeks = JSON.parse(readFileSync(new URL('data/weeks.json', dist), 'utf8')).sort((a, b) => b.date.localeCompare(a.date));
const images = readdirSync(dist).filter((f) => /^ogp-\d{4}-\d{2}-\d{2}\.png$/.test(f)).sort().reverse();
const imageFor = (date) => (images.includes(`ogp-${date}.png`) ? `ogp-${date}.png` : images.find((f) => f.slice(4, 14) <= date) ?? images[0]);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const setHead = (src, { title, url, image, base }) => {
  let out = src
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/(<meta property="og:title" content=")[^"]*"/, `$1${esc(title)}"`)
    .replace(/(<meta property="og:image" content=")[^"]*"/, `$1${SITE}${image}"`)
    .replace(/(<meta name="twitter:image" content=")[^"]*"/, `$1${SITE}${image}"`)
    .replace(/(<link rel="artifact-thumbnail" href=")[^"]*"/, `$1${image}"`)
    .replace(/<meta property="og:url"[^>]*>\s*/g, '')
    .replace(/<link rel="canonical"[^>]*>\s*/g, '');
  const extra = `${base ? `<base href="${base}" />\n    ` : ''}<link rel="canonical" href="${url}" />\n    <meta property="og:url" content="${url}" />\n    `;
  return out.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    ${extra}`);
};

const latest = weeks[0];
if (latest && images.length) {
  writeFileSync(new URL('index.html', dist), setHead(html, { title: 'カクヨム タグトレンド｜文庫の栞', url: SITE, image: imageFor(latest.date) }));
}
for (const w of weeks) {
  const dir = new URL(`w/${w.date}/`, dist);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL('index.html', dir), setHead(html, {
    title: `カクヨム タグトレンド ${w.dateLabel}集計｜文庫の栞`,
    url: `${SITE}w/${w.date}/`,
    image: imageFor(w.date) ?? 'mark.svg',
    base: '../../',
  }));
}
const urls = [SITE, ...weeks.map((w) => `${SITE}w/${w.date}/`)];
writeFileSync(new URL('sitemap.xml', dist), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u, i) => `  <url><loc>${u}</loc>${i === 0 && latest ? `<lastmod>${latest.date}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
writeFileSync(new URL('robots.txt', dist), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`);
console.log(`postbuild: ${weeks.length} week page(s), images: ${images.join(', ') || 'none'}`);
if (!existsSync(new URL('w/', dist))) process.exit(1);
