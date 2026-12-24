import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';
import { Pool } from 'pg';
import { connectWithRetry } from './connect.js';

const SHA256 = 'c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f';
const URL = 'https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip';

type Restaurant = {
  id: string; name: string; city: string; cuisine: string; description: string;
  lat: number; lng: number; rating: number; open_hours: string; is_open: boolean; price_band: number;
};
type Dish = {
  id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean;
  spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number;
};

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  const normalized = input.replace(/\r+\n/g, '\n');
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized[i];
    if (c === '"') {
      if (quoted && normalized[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && c === ',') { row.push(field); field = ''; }
    else if (!quoted && c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  check(!quoted, 'Unclosed CSV quote');
  if (row.length || field) { row.push(field); rows.push(row); }
  return rows;
}

function assertParity(csv: string, records: Record<string, unknown>[], keys: string[]) {
  const [header, ...rows] = parseCsv(csv);
  check(JSON.stringify(header) === JSON.stringify(keys), 'CSV headers differ');
  check(rows.length === records.length, 'CSV count differs');
  rows.forEach((row, i) => {
    const record = records[i];
    check(record && row.length === keys.length, 'CSV row shape differs');
    keys.forEach((key, j) => {
      const value = record[key], cell = row[j];
      const equal = Array.isArray(value) ? value.join(';') === cell
        : typeof value === 'number' ? cell !== '' && Number(cell) === value
        : typeof value === 'boolean' ? String(value) === cell?.toLowerCase()
        : value === cell;
      check(equal, 'CSV and JSON differ at row ' + (i + 1) + ', field ' + key);
    });
  });
}

export async function loadCatalog(zipPath?: string): Promise<{ restaurants: Restaurant[]; dishes: Dish[] }> {
  let bytes: Uint8Array;
  if (zipPath) bytes = await readFile(zipPath);
  else {
    const response = await fetch(URL);
    check(response.ok, 'Organizer archive download failed');
    bytes = new Uint8Array(await response.arrayBuffer());
  }
  check(createHash('sha256').update(bytes).digest('hex') === SHA256, 'Organizer archive checksum mismatch');
  const names = ['restaurants.json', 'restaurants.csv', 'dishes.json', 'dishes.csv'];
  const entries = unzipSync(bytes, { filter: entry => names.some(n => entry.name === 'twiggy_genie_v1/' + n) });
  const read = (name: string) => {
    const entry = entries['twiggy_genie_v1/' + name];
    check(entry, 'Missing archive entry ' + name);
    return strFromU8(entry);
  };
  const restaurants = JSON.parse(read('restaurants.json')) as Restaurant[];
  const dishes = JSON.parse(read('dishes.json')) as Dish[];
  check(Array.isArray(restaurants) && restaurants.length === 120 && Array.isArray(dishes) && dishes.length === 3000, 'Unexpected catalog counts');
  assertParity(read('restaurants.csv'), restaurants, ['id','name','city','cuisine','description','lat','lng','rating','open_hours','is_open','price_band']);
  assertParity(read('dishes.csv'), dishes, ['id','restaurant_id','name','veg_type','jain_friendly','spice_level','allergens','price','prep_minutes','rating']);
  const ids = new Set<string>();
  for (const r of restaurants) {
    check(/^R\d{3}$/.test(r.id) && !ids.has(r.id), 'Invalid restaurant ID');
    check([r.name,r.city,r.cuisine,r.description,r.open_hours].every(v => typeof v === 'string' && v.length > 0)
      && Number.isFinite(r.lat) && Math.abs(r.lat) <= 90 && Number.isFinite(r.lng) && Math.abs(r.lng) <= 180
      && Number.isFinite(r.rating) && r.rating >= 0 && r.rating <= 5 && typeof r.is_open === 'boolean'
      && Number.isInteger(r.price_band) && r.price_band >= 1 && r.price_band <= 4, 'Invalid restaurant');
    ids.add(r.id);
  }
  const dishIds = new Set<string>(), counts = new Map<string, number>();
  for (const d of dishes) {
    check(/^D\d{4}$/.test(d.id) && !dishIds.has(d.id) && ids.has(d.restaurant_id), 'Invalid dish ID or reference');
    check(typeof d.name === 'string' && d.name.length > 0 && ['veg','egg','nonveg'].includes(d.veg_type)
      && typeof d.jain_friendly === 'boolean' && Number.isInteger(d.spice_level) && d.spice_level >= 0 && d.spice_level <= 5
      && Array.isArray(d.allergens) && d.allergens.every(a => typeof a === 'string' && a.length > 0)
      && Number.isSafeInteger(d.price * 100) && d.price > 0 && Number.isInteger(d.prep_minutes) && d.prep_minutes > 0
      && Number.isFinite(d.rating) && d.rating >= 0 && d.rating <= 5, 'Invalid dish');
    dishIds.add(d.id);
    counts.set(d.restaurant_id, (counts.get(d.restaurant_id) ?? 0) + 1);
  }
  check(restaurants.every(r => counts.get(r.id) === 25), 'Unexpected menu count');
  return { restaurants, dishes };
}

export async function seedCatalog(pool: Pool, zipPath?: string): Promise<void> {
  const { restaurants, dishes } = await loadCatalog(zipPath);
  const client = await connectWithRetry(() => pool.connect());
  try {
    await client.query('BEGIN');
    // Two bulk statements keep reseeding practical over remote PostgreSQL.
    await client.query(`
      INSERT INTO restaurants
      SELECT * FROM jsonb_populate_recordset(NULL::restaurants, $1::jsonb)
      ON CONFLICT (id) DO UPDATE SET
        name=EXCLUDED.name, city=EXCLUDED.city, cuisine=EXCLUDED.cuisine,
        description=EXCLUDED.description, lat=EXCLUDED.lat, lng=EXCLUDED.lng,
        rating=EXCLUDED.rating, open_hours=EXCLUDED.open_hours,
        is_open=EXCLUDED.is_open, price_band=EXCLUDED.price_band
    `, [JSON.stringify(restaurants)]);
    await client.query(`
      INSERT INTO dishes
      SELECT * FROM jsonb_populate_recordset(NULL::dishes, $1::jsonb)
      ON CONFLICT (id) DO UPDATE SET
        restaurant_id=EXCLUDED.restaurant_id, name=EXCLUDED.name, veg_type=EXCLUDED.veg_type,
        jain_friendly=EXCLUDED.jain_friendly, spice_level=EXCLUDED.spice_level,
        allergens=EXCLUDED.allergens, price_paise=EXCLUDED.price_paise,
        prep_minutes=EXCLUDED.prep_minutes, rating=EXCLUDED.rating
    `, [JSON.stringify(dishes.map(d => ({ ...d, price_paise: d.price * 100 })))]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  check(process.env.DATABASE_URL, 'DATABASE_URL is required');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    await seedCatalog(pool, process.env.TWIGGY_ZIP);
    process.stdout.write('Seeded 120 restaurants and 3000 dishes.\n');
  } finally { await pool.end(); }
}
