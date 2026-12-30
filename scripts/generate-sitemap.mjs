const SUPABASE_URL = 'https://snkdwaatcjmqdhkxiasa.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_5o05x-xTjWYSTGXDBdE-Ug_jwZwASAI';
const PAGE_SIZE = 1000;

function xmlEscape(value) {
  return String(value).replace(/[<>&"']/g, (char) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  })[char]);
}

async function getActiveProducts() {
  const products = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const url = new URL('/rest/v1/products', SUPABASE_URL);
    url.searchParams.set('select', 'id');
    url.searchParams.set('active', 'eq.true');
    url.searchParams.set('order', 'id.asc');
    url.searchParams.set('limit', String(PAGE_SIZE));
    url.searchParams.set('offset', String(offset));

    const response = await fetch(url, {
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
      },
    });
    if (!response.ok) {
      throw new Error(`Supabase product request failed: ${response.status} ${await response.text()}`);
    }

    const page = await response.json();
    if (!Array.isArray(page)) throw new Error('Unexpected Supabase response.');
    products.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return products;
}

const products = await getActiveProducts();
const today = new Date().toISOString().slice(0, 10);
const urls = [
  `  <url><loc>https://mardisshop.ir/</loc><lastmod>${today}</lastmod></url>`,
  ...products
    .filter((product) => Number.isSafeInteger(Number(product.id)) && Number(product.id) > 0)
    .map((product) => {
      const loc = `https://mardisshop.ir/product.html?id=${encodeURIComponent(product.id)}`;
      return `  <url><loc>${xmlEscape(loc)}</loc><lastmod>${today}</lastmod></url>`;
    }),
];

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
await import('node:fs/promises').then(({ writeFile }) => writeFile('sitemap.xml', sitemap, 'utf8'));
console.log(`Generated sitemap.xml with ${urls.length} URLs (${products.length} active products returned).`);
