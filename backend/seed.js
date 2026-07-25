const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');
const pool = require('./db');

const DATA_DIR = '/app/data';

// ==================== NORMALIZATION MAPS ====================

// Aduana codes from Excel sheet "aduanas" (DASHGRACO-FUTURAMA.xlsx)
// Mapping: Detalle aduana name → code from the aduanas catalog
const ADUANA_CODES = {
  'F. Pisiga':                 { code: '421', name: 'Frontera Pisiga', tipo: 'Frontera', ciudad: 'Pisiga' },
  'F. Avaroa':                 { code: '543', name: 'Frontera Avaroa', tipo: 'Frontera', ciudad: 'Avaroa' },
  'F. Apacheta':               { code: '542', name: 'Frontera Apacheta - Hito Cajones', tipo: 'Frontera', ciudad: 'Apacheta' },
  'F. T. Quemado':             { code: '422', name: 'Frontera Tambo Quemado', tipo: 'Frontera', ciudad: 'Tambo Quemado' },
  'F. Desaguadero':            { code: '241', name: 'Frontera Desaguadero', tipo: 'Frontera', ciudad: 'Desaguadero' },
  'F. Puerto Suarez':          { code: '721', name: 'Frontera Puerto Suarez', tipo: 'Frontera', ciudad: 'Puerto Suárez' },
  'F. Yacuiba':                { code: '621', name: 'Frontera Yacuiba', tipo: 'Frontera', ciudad: 'Yacuiba' },
  'F Ca±ada Oruro':            { code: '643', name: 'Frontera Cañada Oruro', tipo: 'Frontera', ciudad: 'Cañada Oruro' },
  'F. Arroyo Concepcion':      { code: '743', name: 'Frontera San Vicente', tipo: 'Frontera', ciudad: 'Arroyo Concepción' },
  'I. Santa Cruz':             { code: '701', name: 'Interior Santa Cruz', tipo: 'Interior', ciudad: 'Santa Cruz' },
  'I. Potosi':                 { code: '501', name: 'Interior Potosí', tipo: 'Interior', ciudad: 'Potosí' },
};

const PAIS_CODES = {
  'ARGENTINA': 'AR', 'Argentina': 'AR',
  'BOLIVIA': 'BO', 'Bolivia': 'BO',
  'BRASIL': 'BR', 'Brasil': 'BR',
  'CHILE': 'CL', 'Chile': 'CL',
  'ESTADOS UNIDOS': 'US', 'Estados Unidos': 'US',
  'PARAGUAY': 'PY', 'Paraguay': 'PY',
  'PERU': 'PE', 'PERÚ': 'PE', 'Perú': 'PE',
};

// ==================== HELPERS ====================

function clean(s) {
  return String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeCompanyName(name) {
  let n = clean(name).toUpperCase();
  n = n.replace(/\./g, '').replace(/\s+/g, ' ').replace(/\s*\(.*?\)\s*/g, ' ').trim();
  n = n.replace(/\sSRL$/, ' S.R.L.');
  n = n.replace(/\sSA$/, ' S.A.');
  n = n.replace(/\sLTDA$/, ' LTDA.');
  n = n.replace(/\s+([A-Z])\s+DE\s+/g, ' $1 DE ');
  n = n.replace(/-EDWIN FLORES COSSIO$/, '');
  return n;
}

function normalizeProviderName(name) {
  let n = clean(name).toUpperCase();
  n = n.replace(/\./g, '').replace(/\s+/g, ' ').trim();
  n = n.replace(/´/g, '');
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
  if (n.startsWith('FCA')) return 'FCA - Franco Transportista';
  if (n.startsWith('DAP')) return 'DAP - Entregada en Lugar';
  if (n.startsWith('FOB')) return 'FOB - Libre a Bordo';
  return n;
}

function normalizeTransportName(name) {
  let n = clean(name).toUpperCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
  if (n.includes('ALBATRAIN')) return 'ALBATRAIN S.R.L.';
  if (n.includes('NIÑO CORIN') || n.includes('NINO CORIN')) return 'NIÑO CORIN ALBA S.R.L.';
  if (n.includes('TRANS PETRO FLAYER')) return 'TRANS PETRO FLAYER S.R.L.';
  if (n.includes('TRANS ZIBUSHIDO')) return 'TRANS ZIBUSHIDO S.R.L.';
  if (n.includes('LIQUITRANS')) return 'LIQUITRANS S.R.L.';
  if (n.includes('LIQTHZ')) return 'LIQTHZ S.R.L.';
  if (n.includes('UNITED TRUCKS')) return 'UNITED TRUCKS S.R.L.';
  return n;
}

// ==================== EXCEL READ ====================

function readSheet(wb, name) {
  const sheet = wb.Sheets[name];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: false });
}

function parseDate(serial) {
  if (!serial || serial < 1) return null;
  const d = new Date((serial - 25569) * 86400 * 1000);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

// ==================== SEED ====================

async function seed() {
  const client = await pool.connect();
  try {

    // Drop existing tables
    await client.query(`
      DROP TABLE IF EXISTS detalles CASCADE;
      DROP TABLE IF EXISTS clientes CASCADE;
      DROP TABLE IF EXISTS proveedores CASCADE;
      DROP TABLE IF EXISTS productos CASCADE;
      DROP TABLE IF EXISTS aduanas CASCADE;
      DROP TABLE IF EXISTS paises CASCADE;
      DROP TABLE IF EXISTS incoterms CASCADE;
      DROP TABLE IF EXISTS transportes CASCADE;
    `);

    // ==================== CREATE CATALOG TABLES ====================

    await client.query(`
      CREATE TABLE clientes (
        id SERIAL PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE,
        nit TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE proveedores (
        id SERIAL PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE,
        pais TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE productos (
        id SERIAL PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE,
        nandina TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE aduanas (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(3) NOT NULL UNIQUE,
        nombre TEXT NOT NULL,
        tipo TEXT NOT NULL,
        ciudad TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE paises (
        id SERIAL PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE,
        codigo_iso2 VARCHAR(2) NOT NULL UNIQUE,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE incoterms (
        id SERIAL PRIMARY KEY,
        codigo VARCHAR(3) NOT NULL UNIQUE,
        descripcion TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE transportes (
        id SERIAL PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE detalles (
        id SERIAL PRIMARY KEY,
        fecha DATE,
        cliente_id INTEGER REFERENCES clientes(id),
        proveedor_id INTEGER REFERENCES proveedores(id),
        producto_id INTEGER REFERENCES productos(id),
        aduana_id INTEGER REFERENCES aduanas(id),
        pais_procedencia_id INTEGER REFERENCES paises(id),
        incoterm_id INTEGER REFERENCES incoterms(id),
        transporte_id INTEGER REFERENCES transportes(id),
        us_unitario DECIMAL(10,2),
        us_precio_marcador DECIMAL(10,2),
        cantidad DECIMAL(10,4),
        tarifa_flete DECIMAL(10,2),
        tramo_flete TEXT,
        crt TEXT,
        modalidad_despacho TEXT,
        dim_dam TEXT,
        lugar_entrega TEXT,
        uso TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      );
    `);

    console.log('Tables created');

    // ==================== READ EXCEL ====================
    const dataPath = path.join(DATA_DIR, 'futura.xlsx');
    if (!fs.existsSync(dataPath)) {
      console.error('futura.xlsx not found at', dataPath);
      return;
    }

    const wb = XLSX.readFile(dataPath);
    const rawRows = readSheet(wb, 'Detalle');
    if (rawRows.length < 2) { console.error('No data rows'); return; }

    const headers = rawRows[0].map(clean);
    const rows = rawRows.slice(1).map(row => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = row[i] !== undefined && row[i] !== null ? row[i] : ''; });
      return obj;
    }).filter(r => {
      // Filter out rows without key data
      if (!clean(r['Importador']) || !clean(r['Aduana'])) return false;
      // Filter out outliers: unitario > 2000 with tiny quantity suggests data error
      const unitario = parseFloat(r['U$S Unitario']) || 0;
      const cantidad = parseFloat(r['Cantidad']) || 0;
      if (unitario > 2000 && cantidad < 5) return false;
      if (unitario > 10000) return false;
      return true;
    });

    // ==================== COLLECT UNIQUE VALUES ====================
    const clientesMap = new Map();  // nombre -> { nit }
    const proveedoresSet = new Map();
    const productosSet = new Map();
    const paisesSet = new Map();
    const incotermsSet = new Map();
    const transportesSet = new Map();

    rows.forEach(r => {
      const impName = normalizeCompanyName(r['Importador']);
      const ruc = clean(r['Importador Ruc']);
      if (impName) {
        if (!clientesMap.has(impName)) clientesMap.set(impName, ruc);
        else if (!clientesMap.get(impName) && ruc) clientesMap.set(impName, ruc);
      }

      const provName = normalizeProviderName(r['Proveedor']);
      if (provName && !proveedoresSet.has(provName)) proveedoresSet.set(provName, true);

      const prod = clean(r['PRODUCTO']).toUpperCase();
      if (prod && !productosSet.has(prod)) {
        const nandina = prod === 'DIESEL' || prod === 'DIESEL' ? '27101921' : '27101220';
        productosSet.set(prod, nandina);
      }

      const pais = clean(r['País de Procedencia']);
      if (pais) {
        const code = PAIS_CODES[pais] || pais.substring(0,2).toUpperCase();
        if (!paisesSet.has(pais)) paisesSet.set(pais, code);
      }

      const incoterm = normalizeIncoterm(r['Incoterm']);
      if (incoterm) {
        const parts = incoterm.split(' - ');
        const cod = parts[0].trim();
        const desc = parts.length > 1 ? incoterm : cod;
        if (!incotermsSet.has(cod)) incotermsSet.set(cod, desc);
      }

      const transp = normalizeTransportName(r['Empresa de Transporte']);
      if (transp && !transportesSet.has(transp)) transportesSet.set(transp, true);
    });

    // ==================== INSERT CATALOGS ====================

    // ADUANAS
    for (const [name, info] of Object.entries(ADUANA_CODES)) {
      await client.query(
        'INSERT INTO aduanas (codigo, nombre, tipo, ciudad) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [info.code, info.name, info.tipo, info.ciudad]
      );
    }
    console.log(`Aduanas: ${Object.keys(ADUANA_CODES).length}`);

    // CLIENTES
    for (const [name, nit] of clientesMap) {
      await client.query(
        'INSERT INTO clientes (nombre, nit) VALUES ($1,$2) ON CONFLICT (nombre) DO NOTHING',
        [name, nit || null]
      );
    }
    console.log(`Clientes: ${clientesMap.size}`);

    // PROVEEDORES
    for (const name of proveedoresSet.keys()) {
      await client.query(
        'INSERT INTO proveedores (nombre) VALUES ($1) ON CONFLICT (nombre) DO NOTHING',
        [name]
      );
    }
    console.log(`Proveedores: ${proveedoresSet.size}`);

    // PRODUCTOS
    for (const [name, nandina] of productosSet) {
      await client.query(
        'INSERT INTO productos (nombre, nandina) VALUES ($1,$2) ON CONFLICT (nombre) DO NOTHING',
        [name, nandina]
      );
    }
    console.log(`Productos: ${productosSet.size}`);

    // PAISES (deduplicate by ISO code)
    const paisesByCode = new Map();
    for (const [name, code] of paisesSet) {
      let displayName = name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
      // fix common capitalization
      if (displayName === 'Estados unidos') displayName = 'Estados Unidos';
      if (displayName === 'Perú' || displayName === 'Peru') displayName = 'Perú';
      if (!paisesByCode.has(code)) {
        paisesByCode.set(code, displayName);
      }
    }
    for (const [code, name] of paisesByCode) {
      await client.query(
        'INSERT INTO paises (nombre, codigo_iso2) VALUES ($1,$2) ON CONFLICT (codigo_iso2) DO UPDATE SET nombre = EXCLUDED.nombre',
        [name, code]
      );
    }
    console.log(`Paises: ${paisesByCode.size}`);

    // INCOTERMS
    for (const [cod, desc] of incotermsSet) {
      await client.query(
        'INSERT INTO incoterms (codigo, descripcion) VALUES ($1,$2) ON CONFLICT (codigo) DO NOTHING',
        [cod, desc]
      );
    }
    console.log(`Incoterms: ${incotermsSet.size}`);

    // TRANSPORTES
    for (const name of transportesSet.keys()) {
      await client.query(
        'INSERT INTO transportes (nombre) VALUES ($1) ON CONFLICT (nombre) DO NOTHING',
        [name]
      );
    }
    console.log(`Transportes: ${transportesSet.size}`);

    // ==================== BUILD LOOKUP MAPS ====================

    const lookup = {};
    const tables = ['clientes', 'proveedores', 'productos', 'aduanas', 'paises', 'incoterms', 'transportes'];
    for (const t of tables) {
      const { rows: r } = await client.query(`SELECT * FROM ${t}`);
      lookup[t] = {};
      r.forEach(row => {
        const key = t === 'aduanas' ? row.codigo : t === 'incoterms' ? row.codigo : t === 'paises' ? row.codigo_iso2 : row.nombre;
        lookup[t][key] = row.id;
      });
    }

    // ==================== INSERT DETALLES ====================
    let inserted = 0;
    const batchSize = 200;

    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize);
      await client.query('BEGIN');

      for (const r of batch) {
        const impName = normalizeCompanyName(r['Importador']);
        const provName = normalizeProviderName(r['Proveedor']);
        const prod = clean(r['PRODUCTO']).toUpperCase();
        const aduanaName = clean(r['Aduana']);
        const aduanaInfo = ADUANA_CODES[aduanaName];
        const paisName = clean(r['País de Procedencia']);
        const paisDisplay = paisName.charAt(0).toUpperCase() + paisName.slice(1).toLowerCase();
        const paisCode = PAIS_CODES[paisName] || (paisDisplay ? paisDisplay.substring(0,2).toUpperCase() : 'XX');
        const incotermNorm = normalizeIncoterm(r['Incoterm']);
        const incotermCode = incotermNorm.split(' - ')[0].trim();
        const transpName = normalizeTransportName(r['Empresa de Transporte']);

        const clienteId = lookup.clientes[impName] || null;
        const proveedorId = lookup.proveedores[provName] || null;
        const productoId = lookup.productos[prod] || null;
        const aduanaId = aduanaInfo ? lookup.aduanas[aduanaInfo.code] : null;
        const paisId = lookup.paises[paisCode] || null;
        const incotermId = lookup.incoterms[incotermCode] || null;
        const transporteId = lookup.transportes[transpName] || null;

        await client.query(
          `INSERT INTO detalles (fecha, cliente_id, proveedor_id, producto_id, aduana_id, pais_procedencia_id, incoterm_id, transporte_id, us_unitario, us_precio_marcador, cantidad, tarifa_flete, tramo_flete, crt, modalidad_despacho, dim_dam, lugar_entrega, uso)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
          [
            parseDate(r['Fecha']),
            clienteId,
            proveedorId,
            productoId,
            aduanaId,
            paisId,
            incotermId,
            transporteId,
            parseFloat(r['U$S Unitario']) || 0,
            parseFloat(r['U$S PRECIO MARCADOR']) || 0,
            parseFloat(r['Cantidad']) || 0,
            parseFloat(r['Tarifa flete $/M3']) || 0,
            clean(r['Tramo de Flete']) || null,
            clean(r['CRT']) || null,
            clean(r['MODALIDAD DE DESPACHO']) || null,
            clean(r['DIM/DAM']) || null,
            clean(r['LUGAR DE ENTREGA FINAL']) || null,
            clean(r['USO']) || null,
          ]
        );
        inserted++;
      }

      await client.query('COMMIT');
    }

    console.log(`Detalles: ${inserted} rows`);

    // Indexes
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_detalles_fecha ON detalles(fecha);
      CREATE INDEX IF NOT EXISTS idx_detalles_cliente ON detalles(cliente_id);
      CREATE INDEX IF NOT EXISTS idx_detalles_proveedor ON detalles(proveedor_id);
      CREATE INDEX IF NOT EXISTS idx_detalles_aduana ON detalles(aduana_id);
      CREATE INDEX IF NOT EXISTS idx_detalles_pais ON detalles(pais_procedencia_id);
    `);

    console.log('Seed complete');
  } finally {
    client.release();
  }
}

module.exports = { seed };
