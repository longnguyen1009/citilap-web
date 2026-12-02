#!/usr/bin/env node
/**
 * Standardizes Product.series (while preserving Product.model Part Numbers)
 * and links multi-configuration sibling products into ProductConfigGroup / ProductConfigGroupMember.
 *
 * Usage:
 *   node scripts/standardize-product-series-and-groups.mjs --local               (dry-run)
 *   node scripts/standardize-product-series-and-groups.mjs --local --apply       (apply to local D1)
 *   node scripts/standardize-product-series-and-groups.mjs --remote --env production --apply
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const isApply = args.includes('--apply');
const isRemote = args.includes('--remote');
const envIdx = args.indexOf('--env');
const envName = envIdx >= 0 ? args[envIdx + 1] : null;
const dbName = envName ? 'DB' : 'citilap-db-dev';

function cleanSpaces(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function slugify(input) {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function inferStandardSeries(name, brand) {
  if (!name) return '';
  let base = name.split('|')[0].trim();

  base = base
    .replace(/^(?:\[[^\]]+\]\s*)+/g, '')
    .replace(/^(?:\([^)]*(?:new|like\s*new|outlet|used)[^)]*\)\s*)+/gi, '')
    .replace(/^Laptop\s+(?:Gaming\s+)?/i, '')
    .trim();

  base = base
    .replace(/\s+(?:Core\s+)?(?:Ultra\s+[3579]|i[3579]|Ryzen\s+[3579]|R[3579]|M[1-5])\s*[-–—]?\s*\d{3,5}[A-Z]{0,3}.*$/i, '')
    .replace(/\s+(?:RTX|GTX)\s*\d{4}.*$/i, '')
    .replace(/\s+\d+GB\b.*$/i, '')
    .trim();

  base = base
    .replace(/\s+[A-Z0-9]{8,}$/g, '')
    .replace(/\s+[-–—]\s*$/, '')
    .trim();

  base = base
    .replace(/\bLenovo\s+Gaming\s+LOQ\b/i, 'Lenovo LOQ')
    .replace(/\bAsus\s+TUF\s+Gaming\b/i, 'ASUS TUF Gaming')
    .replace(/\bAsus\s+ROG\b/i, 'ASUS ROG')
    .replace(/\bAcer\s+Nitro\b/i, 'Acer Nitro')
    .replace(/\bAcer\s+Predator\b/i, 'Acer Predator')
    .replace(/\bHP\s+Victus\b/i, 'HP Victus')
    .replace(/\bDell\s+XPS\b/i, 'Dell XPS')
    .replace(/\bMacBook\s+Air\b/i, 'MacBook Air')
    .replace(/\bMacBook\s+Pro\b/i, 'MacBook Pro');

  if (brand && base.length < 4) {
    base = `${brand} ${base}`.trim();
  }
  return cleanSpaces(base);
}

function sqlStr(v) {
  if (v === null || v === undefined) return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

function runWrangler(extraArgs) {
  const wranglerBin = path.resolve(process.cwd(), 'node_modules/wrangler/bin/wrangler.js');
  const baseArgs = [wranglerBin, 'd1', 'execute', dbName];
  if (isRemote) baseArgs.push('--remote');
  else baseArgs.push('--local');
  if (envName) baseArgs.push('--env', envName);
  baseArgs.push(...extraArgs);

  return execFileSync(process.execPath, baseArgs, {
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

console.log(`Querying products from ${dbName} (${isRemote ? 'remote' : 'local'}${envName ? `, env=${envName}` : ''})...`);
const rawOut = runWrangler([
  '--json',
  '--command',
  "SELECT id, name, model, series, brand, brandId, condition, price, status FROM Product WHERE deletedAt IS NULL ORDER BY name ASC",
]);

const jsonStart = rawOut.indexOf('[');
const parsed = JSON.parse(rawOut.slice(jsonStart));
const products = parsed[0]?.results || [];

console.log(`Loaded ${products.length} products.`);

const buckets = new Map();
const seriesUpdates = [];

for (const p of products) {
  const inferred = (p.series && p.series.trim()) || inferStandardSeries(p.name, p.brand);
  if (!inferred || inferred.length < 4) continue;

  if (!p.series || !p.series.trim()) {
    seriesUpdates.push({ id: p.id, series: inferred });
  }

  if (p.status !== 'ACTIVE') continue;

  const slug = slugify(inferred);
  if (!slug) continue;
  let bucket = buckets.get(slug);
  if (!bucket) {
    bucket = {
      name: inferred,
      slug,
      brandId: p.brandId || null,
      products: [],
    };
    buckets.set(slug, bucket);
  }
  if (!bucket.brandId && p.brandId) bucket.brandId = p.brandId;
  bucket.products.push(p);
}

const multiGroups = [...buckets.values()]
  .filter(b => b.products.length >= 2)
  .sort((a, b) => b.products.length - a.products.length || a.name.localeCompare(b.name));

const totalGroupedProducts = multiGroups.reduce((sum, g) => sum + g.products.length, 0);

console.log('\n=== SUMMARY ===');
console.log(`Products to populate series: ${seriesUpdates.length}`);
console.log(`Multi-config groups (>= 2 active products): ${multiGroups.length}`);
console.log(`Total active products linked in groups: ${totalGroupedProducts} / ${products.filter(p => p.status === 'ACTIVE').length}`);
console.log('\nTop 25 groups:');
for (const g of multiGroups.slice(0, 25)) {
  const conds = [...new Set(g.products.map(p => p.condition))].join('/');
  console.log(`  - ${g.name} (${g.products.length} SP, ${conds}) [${g.slug}]`);
}

if (!isApply) {
  console.log('\nDry-run complete. Re-run with --apply to write to D1.');
  process.exit(0);
}

// Build SQL statements
const now = new Date().toISOString();
const sqlLines = [];

for (const u of seriesUpdates) {
  sqlLines.push(
    `UPDATE "Product" SET "series" = ${sqlStr(u.series)} WHERE "id" = ${sqlStr(u.id)} AND ("series" IS NULL OR TRIM("series") = '');`
  );
}

for (const g of multiGroups) {
  const gid = `cfg_${crypto.createHash('sha1').update(g.slug).digest('hex').slice(0, 16)}`;
  sqlLines.push(
    `INSERT OR IGNORE INTO "ProductConfigGroup" ("id", "name", "slug", "brandId", "sortOrder", "createdAt", "updatedAt") VALUES (${sqlStr(gid)}, ${sqlStr(g.name)}, ${sqlStr(g.slug)}, ${sqlStr(g.brandId)}, 0, ${sqlStr(now)}, ${sqlStr(now)});`
  );
  // Sort members by price ascending so initial order is clean
  const sortedMembers = [...g.products].sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
  sortedMembers.forEach((p, idx) => {
    sqlLines.push(
      `INSERT OR IGNORE INTO "ProductConfigGroupMember" ("groupId", "productId", "sortOrder", "createdAt") SELECT "id", ${sqlStr(p.id)}, ${idx}, ${sqlStr(now)} FROM "ProductConfigGroup" WHERE "slug" = ${sqlStr(g.slug)};`
    );
  });
}

const tmpSqlPath = path.join(os.tmpdir(), `citilap-standardize-groups-${Date.now()}.sql`);
fs.writeFileSync(tmpSqlPath, sqlLines.join('\n'), 'utf8');
console.log(`\nApplying ${sqlLines.length} SQL statements via ${tmpSqlPath}...`);

try {
  const applyOut = runWrangler(['--file', tmpSqlPath]);
  console.log(applyOut);
  console.log('Done! Series standardized and ProductConfigGroups populated.');
} finally {
  fs.rmSync(tmpSqlPath, { force: true });
}
