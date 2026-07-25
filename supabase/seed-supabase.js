// Seed Supabase database from Excel file
// Usage: SUPABASE_URL=xxx SUPABASE_KEY=xxx node seed-supabase.js

const { createClient } = require('@supabase/supabase-js');
const XLSX = require('xlsx');
const path = require('path');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error('Set SUPABASE_URL and SUPABASE_KEY env vars');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const DATA_DIR = path.join(__dirname, '..');
const EXCEL_FILE = path.join(DATA_DIR, 'DASHGRACO-FUTURAMA.xlsx');

// ==================== NORMALIZATION (same as backend/seed.js) ====================

function clean(s) {
  return String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseDate(serial) {
  if (!serial || serial < 1) return null;
  const d = new Date((serial - 25569) * 86400 * 1000);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

const ADUANA_CODES = {
  'F. Pisiga':            { code: '421', name: 'Frontera Pisiga', tipo: 'Frontera', ciudad: 'Pisiga' },
  'F. Avaroa':            { code: '543', name: 'Frontera Avaroa', tipo: 'Frontera', ciudad: 'Avaroa' },
  'F. Apacheta':          { code: '542', name: 'Frontera Apacheta - Hito Cajones', tipo: 'Frontera', ciudad: 'Apacheta' },
  'F. T. Quemado':        { code: '422', name: 'Frontera Tambo Quemado', tipo: 'Frontera', ciudad: 'Tambo Quemado' },
  'F. Desaguadero':       { code: '241', name: 'Frontera Desaguadero', tipo: 'Frontera', ciudad: 'Desaguadero' },
  'F. Puerto Suarez':     { code: '721', name: 'Frontera Puerto Suarez', tipo: 'Frontera', ciudad: 'Puerto Suárez' },
  'F. Yacuiba':           { code: '621', name: 'Frontera Yacuiba', tipo: 'Frontera', ciudad: 'Yacuiba' },
  'F Ca±ada Oruro':       { code: '643', name: 'Frontera Cañada Oruro', tipo: 'Frontera', ciudad: 'Cañada Oruro' },
  'F. Arroyo Concepcion': { code: '743', name: 'Frontera San Vicente', tipo: 'Frontera', ciudad: 'Arroyo Concepción' },
  'I. Santa Cruz':        { code: '701', name: 'Interior Santa Cruz', tipo: 'Interior', ciudad: 'Santa Cruz' },
  'I. Potosi':            { code: '501', name: 'Interior Potosí', tipo: 'Interior', ciudad: 'Potosí' },
};

const PAIS_CODES = {
  'ARGENTINA':'AR','Argentina':'AR','BRASIL':'BR','Brasil':'BR',
  'CHILE':'CL','Chile':'CL','ESTADOS UNIDOS':'US','Estados Unidos':'US',
  'PARAGUAY':'PY','Paraguay':'PY','PERU':'PE','PERÚ':'PE','Perú':'PE',
};

function normalizeCompany(name) {
  let n = clean(name).toUpperCase().replace(/\./g,'').replace(/\s+/g,' ').replace(/\s*\(.*?\)\s*/g,' ').trim();
  n = n.replace(/\sSRL$/, ' S.R.L.').replace(/\sSA$/, ' S.A.').replace(/\sLTDA$/, ' LTDA.');
  n = n.replace(/-EDWIN FLORES COSSIO$/, '');
  return n;
}

function normalizeProvider(name) {
  let n = clean(name).toUpperCase().replace(/\./g,'').replace(/\s+/g,' ').trim().replace(/´/g,'');
  if (n.includes('COPEC')) return 'COPEC S.A.';
  if (n.includes('PRIMAX')) return 'CORPORACION PRIMAX S.A.';
  if (n.includes('ENEX')) return 'EMPRESA NACIONAL DE ENERGIA ENEX S.A.';
  if (n.includes('TRAFIGURA CHILE')) return 'TRAFIGURA CHILE LTDA.';
  if (n.includes('TRAFIGURA PTE')) return 'TRAFIGURA PTE LTD.';
  if (n.includes('TRAFIGURA S.A')) return 'TRAFIGURA S.A.';
  if (n.includes('TRANFIGURA')) return 'TRAFIGURA PTE LTD.';
  if (n.includes('PETROPERU') || n.includes('PETROLEOS DEL PERU')) return 'PETROPERU S.A.';
  if (n.includes('ENERGIGAS')) return 'ENERGIGAS S.A.C.';
  if (n.includes('TERMINALES Y LOGISTICA')) return 'TERMINALES Y LOGISTICA PORTUARIA S.A.';
  if (n.includes('PLUSPETROL')) return 'PLUSPETROL PERU CORPORATION S.A.';
  if (n.includes('MONTE ALEGRE')) return 'MONTE ALEGRE S.A.';
  if (n.includes('BB ANDES') || n.includes('BB ENERGY')) return 'BB ENERGY S.R.L.';
  return n;
}

function normalizeIncoterm(name) {
  let n = clean(name).toUpperCase();
  if (n.startsWith('FCA')) return 'FCA';
  if (n.startsWith('DAP')) return 'DAP';
  if (n.startsWith('FOB')) return 'FOB';
  return n.substring(0,3);
}

function normalizeTransport(name) {
  let n = clean(name).toUpperCase().replace(/\./g,'').replace(/\s+/g,' ').trim();
  if (n.includes('ALBATRAIN')) return 'ALBATRAIN S.R.L.';
  if (n.includes('NIÑO CORIN')||n.includes('NINO CORIN')) return 'NIÑO CORIN ALBA S.R.L.';
  if (n.includes('TRANS PETRO FLAYER')) return 'TRANS PETRO FLAYER S.R.L.';
  if (n.includes('TRANS ZIBUSHIDO')) return 'TRANS ZIBUSHIDO S.R.L.';
  if (n.includes('LIQUITRANS')) return 'LIQUITRANS S.R.L.';
  if (n.includes('LIQTHZ')) return 'LIQTHZ S.R.L.';
  if (n.includes('UNITED TRUCKS')) return 'UNITED TRUCKS S.R.L.';
  return n;
}

// ==================== READ EXCEL ====================

const wb = XLSX.readFile(EXCEL_FILE);
const sheet = wb.Sheets['Detalle'];
const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: false });

const headers = raw[0].map(clean);
const rows = raw.slice(1).map(row => {
  const obj = {};
  headers.forEach((h,i) => { obj[h] = row[i] !== undefined && row[i] !== null ? row[i] : ''; });
  return obj;
}).filter(r => clean(r['Importador']) && clean(r['Aduana'])).filter(r => {
  const u = parseFloat(r['U$S Unitario']) || 0;
  const c = parseFloat(r['Cantidad']) || 0;
  if (u > 2000 && c < 5) return false;
  if (u > 10000) return false;
  return true;
});

async function seed() {
  // 1. Insert aduanas
  console.log('Inserting aduanas...');
  for (const [, info] of Object.entries(ADUANA_CODES)) {
    await supabase.from('aduanas').upsert({
      codigo: info.code, nombre: info.name, tipo: info.tipo, ciudad: info.ciudad
    }, { onConflict: 'codigo' });
  }

  // 2. Collect + insert clientes
  console.log('Collecting clientes...');
  const clientesMap = new Map();
  rows.forEach(r => {
    const cn = normalizeCompany(r['Importador']);
    const ruc = clean(r['Importador Ruc']);
    if (cn) { if (!clientesMap.has(cn)) clientesMap.set(cn, ruc); else if (!clientesMap.get(cn) && ruc) clientesMap.set(cn, ruc); }
  });
  const clientesArr = [...clientesMap].map(([nombre, nit]) => ({ nombre, nit: nit || null }));
  console.log(`Inserting ${clientesArr.length} clientes...`);
  for (const c of clientesArr) {
    await supabase.from('clientes').upsert(c, { onConflict: 'nombre' });
  }

  // 3. Proveedores
  console.log('Collecting proveedores...');
  const provSet = new Set();
  rows.forEach(r => { const pn = normalizeProvider(r['Proveedor']); if (pn) provSet.add(pn); });
  const provArr = [...provSet].map(nombre => ({ nombre }));
  console.log(`Inserting ${provArr.length} proveedores...`);
  for (const p of provArr) {
    await supabase.from('proveedores').upsert(p, { onConflict: 'nombre' });
  }

  // 4. Productos
  console.log('Collecting productos...');
  const prodMap = new Map();
  rows.forEach(r => {
    const p = clean(r['PRODUCTO']).toUpperCase();
    if (p && !prodMap.has(p)) prodMap.set(p, p==='DIESEL'?'27101921':'27101220');
  });
  const prodArr = [...prodMap].map(([nombre, nandina]) => ({ nombre, nandina }));
  console.log(`Inserting ${prodArr.length} productos...`);
  for (const p of prodArr) {
    await supabase.from('productos').upsert(p, { onConflict: 'nombre' });
  }

  // 5. Paises
  console.log('Collecting paises...');
  const paisesMap = new Map();
  rows.forEach(r => {
    const pais = clean(r['País de Procedencia']);
    if (!pais) return;
    const code = PAIS_CODES[pais] || pais.substring(0,2).toUpperCase();
    const display = pais.charAt(0).toUpperCase()+pais.slice(1).toLowerCase();
    if (display==='Estados unidos') paisesMap.set(code, 'Estados Unidos');
    else paisesMap.set(code, display);
  });
  const paisesArr = [...paisesMap].map(([codigo_iso2, nombre]) => ({ nombre, codigo_iso2 }));
  console.log(`Inserting ${paisesArr.length} paises...`);
  for (const p of paisesArr) {
    await supabase.from('paises').upsert(p, { onConflict: 'codigo_iso2' });
  }

  // 6. Incoterms
  console.log('Collecting incoterms...');
  const incSet = new Set();
  rows.forEach(r => { const inc = normalizeIncoterm(r['Incoterm']); if (inc) incSet.add(inc); });
  const incArr = [...incSet].map(codigo => ({ codigo, descripcion: codigo }));
  console.log(`Inserting ${incArr.length} incoterms...`);
  for (const i of incArr) {
    await supabase.from('incoterms').upsert(i, { onConflict: 'codigo' });
  }

  // 7. Transportes
  console.log('Collecting transportes...');
  const transSet = new Set();
  rows.forEach(r => { const tr = normalizeTransport(r['Empresa de Transporte']); if (tr) transSet.add(tr); });
  const transArr = [...transSet].map(nombre => ({ nombre }));
  console.log(`Inserting ${transArr.length} transportes...`);
  for (const t of transArr) {
    await supabase.from('transportes').upsert(t, { onConflict: 'nombre' });
  }

  // 8. Fetch all catalog IDs
  console.log('Fetching catalog IDs...');
  const { data: clData } = await supabase.from('clientes').select('id,nombre');
  const { data: prData } = await supabase.from('proveedores').select('id,nombre');
  const { data: pdData } = await supabase.from('productos').select('id,nombre');
  const { data: adData } = await supabase.from('aduanas').select('id,codigo');
  const { data: paData } = await supabase.from('paises').select('id,codigo_iso2');
  const { data: inData } = await supabase.from('incoterms').select('id,codigo');
  const { data: trData } = await supabase.from('transportes').select('id,nombre');

  const clMap = {}; clData.forEach(r => { clMap[r.nombre] = r.id; });
  const prMap = {}; prData.forEach(r => { prMap[r.nombre] = r.id; });
  const pdMap = {}; pdData.forEach(r => { pdMap[r.nombre] = r.id; });
  const adMap = {}; adData.forEach(r => { adMap[r.codigo] = r.id; });
  const paMap = {}; paData.forEach(r => { paMap[r.codigo_iso2] = r.id; });
  const inMap = {}; inData.forEach(r => { inMap[r.codigo] = r.id; });
  const trMap = {}; trData.forEach(r => { trMap[r.nombre] = r.id; });

  // 9. Insert detalles in batches
  console.log(`Inserting ${rows.length} detalles...`);
  let batch = [];
  let count = 0;

  for (const r of rows) {
    const impName = normalizeCompany(r['Importador']);
    const provName = normalizeProvider(r['Proveedor']);
    const prod = clean(r['PRODUCTO']).toUpperCase();
    const aduanaName = clean(r['Aduana']);
    const aduanaInfo = ADUANA_CODES[aduanaName];
    const paisName = clean(r['País de Procedencia']);
    const paisCode = PAIS_CODES[paisName] || paisName.substring(0,2).toUpperCase();
    const incotermCod = normalizeIncoterm(r['Incoterm']);
    const transpName = normalizeTransport(r['Empresa de Transporte']);

    batch.push({
      fecha: parseDate(r['Fecha']),
      cliente_id: clMap[impName] || null,
      proveedor_id: prMap[provName] || null,
      producto_id: pdMap[prod] || null,
      aduana_id: aduanaInfo ? adMap[aduanaInfo.code] : null,
      pais_procedencia_id: paMap[paisCode] || null,
      incoterm_id: inMap[incotermCod] || null,
      transporte_id: transpName ? (trMap[transpName] || null) : null,
      us_unitario: parseFloat(r['U$S Unitario']) || 0,
      us_precio_marcador: parseFloat(r['U$S PRECIO MARCADOR']) || 0,
      cantidad: parseFloat(r['Cantidad']) || 0,
      tarifa_flete: parseFloat(r['Tarifa flete $/M3']) || 0,
      tramo_flete: clean(r['Tramo de Flete']) || null,
      crt: clean(r['CRT']) || null,
      modalidad_despacho: clean(r['MODALIDAD DE DESPACHO']) || null,
      dim_dam: clean(r['DIM/DAM']) || null,
      lugar_entrega: clean(r['LUGAR DE ENTREGA FINAL']) || null,
      uso: clean(r['USO']) || null,
    });

    count++;

    if (batch.length >= 100) {
      const { error } = await supabase.from('detalles').insert(batch);
      if (error) { console.error('Batch error:', error.message); process.exit(1); }
      console.log(`  ${count}/${rows.length} detalles inserted`);
      batch = [];
    }
  }

  // Final batch
  if (batch.length > 0) {
    const { error } = await supabase.from('detalles').insert(batch);
    if (error) { console.error('Final batch error:', error.message); process.exit(1); }
  }

  console.log(`\nDone! ${count} detalles inserted.`);
}

seed().catch(e => { console.error(e); process.exit(1); });
