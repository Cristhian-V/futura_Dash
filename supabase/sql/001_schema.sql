-- Schema: Importaciones de Combustible Bolivia 2026
-- Ejecutar en Supabase SQL Editor

CREATE TABLE clientes (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  nit TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE proveedores (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  pais TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE productos (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  nandina TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE aduanas (
  id SERIAL PRIMARY KEY,
  codigo VARCHAR(3) NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  tipo TEXT NOT NULL,
  ciudad TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE paises (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  codigo_iso2 VARCHAR(2) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE incoterms (
  id SERIAL PRIMARY KEY,
  codigo VARCHAR(3) NOT NULL UNIQUE,
  descripcion TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE transportes (
  id SERIAL PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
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
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_detalles_fecha ON detalles(fecha);
CREATE INDEX idx_detalles_cliente ON detalles(cliente_id);
CREATE INDEX idx_detalles_proveedor ON detalles(proveedor_id);
CREATE INDEX idx_detalles_aduana ON detalles(aduana_id);
CREATE INDEX idx_detalles_pais ON detalles(pais_procedencia_id);
CREATE INDEX idx_detalles_producto ON detalles(producto_id);
