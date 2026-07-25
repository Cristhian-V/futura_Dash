-- Funciones import/export para Supabase
-- Ejecutar en SQL Editor

-- Export: devuelve todas las tablas como JSON
CREATE OR REPLACE FUNCTION export_excel_data()
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  result jsonb;
BEGIN
  SELECT jsonb_build_object(
    'clientes', (SELECT jsonb_agg(row_to_json(t) ORDER BY nombre) FROM (SELECT nombre, nit FROM clientes ORDER BY nombre) t),
    'proveedores', (SELECT jsonb_agg(row_to_json(t) ORDER BY nombre) FROM (SELECT nombre FROM proveedores ORDER BY nombre) t),
    'productos', (SELECT jsonb_agg(row_to_json(t) ORDER BY nombre) FROM (SELECT nombre, nandina FROM productos ORDER BY nombre) t),
    'aduanas', (SELECT jsonb_agg(row_to_json(t) ORDER BY codigo) FROM (SELECT codigo, nombre, tipo, ciudad FROM aduanas ORDER BY codigo) t),
    'paises', (SELECT jsonb_agg(row_to_json(t) ORDER BY nombre) FROM (SELECT nombre, codigo_iso2 FROM paises ORDER BY nombre) t),
    'incoterms', (SELECT jsonb_agg(row_to_json(t) ORDER BY codigo) FROM (SELECT codigo, descripcion FROM incoterms ORDER BY codigo) t),
    'transportes', (SELECT jsonb_agg(row_to_json(t) ORDER BY nombre) FROM (SELECT nombre FROM transportes ORDER BY nombre) t),
    'detalles', (SELECT jsonb_agg(row_to_json(t) ORDER BY dim_dam NULLS LAST, id) FROM (
      SELECT d.dim_dam, cl.nombre as importador, cl.nit as importador_nit,
        d.fecha, prod.nombre as producto, a.nombre as aduana,
        pr.nombre as proveedor, p.nombre as pais_procedencia,
        d.us_unitario, d.us_precio_marcador, d.cantidad as cantidad_m3,
        inc.codigo as incoterm, t.nombre as transporte,
        d.tarifa_flete as tarifa_flete_usd_m3, d.tramo_flete,
        d.crt, d.modalidad_despacho, d.lugar_entrega, d.uso
      FROM detalles d
      LEFT JOIN clientes cl ON cl.id = d.cliente_id
      LEFT JOIN proveedores pr ON pr.id = d.proveedor_id
      LEFT JOIN productos prod ON prod.id = d.producto_id
      LEFT JOIN aduanas a ON a.id = d.aduana_id
      LEFT JOIN paises p ON p.id = d.pais_procedencia_id
      LEFT JOIN incoterms inc ON inc.id = d.incoterm_id
      LEFT JOIN transportes t ON t.id = d.transporte_id
      ORDER BY d.dim_dam NULLS LAST, d.id
    ) t)
  ) INTO result;
  RETURN result;
END;
$$;

-- Import: recibe JSON con todas las hojas, actualiza/inserta
CREATE OR REPLACE FUNCTION import_excel_data(payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  row record;
  key_val text;
  ex_id int;
  cat_ins int := 0; cat_upd int := 0;
  det_ins int := 0; det_upd int := 0; det_err int := 0;
  cid int; prid int; pdid int; adid int; paid int; incid int; trid int;
  v_dim_dam text;
BEGIN
  -- 1. Procesar catálogos (clientes, proveedores, productos, paises, incoterms, transportes)
  FOR row IN SELECT * FROM jsonb_to_recordset(payload->'clientes') AS x(nombre text, nit text) LOOP
    key_val := trim(coalesce(row.nombre,''));
    IF key_val = '' THEN CONTINUE; END IF;
    SELECT id INTO ex_id FROM clientes WHERE nombre = key_val;
    IF FOUND THEN UPDATE clientes SET nit = row.nit WHERE id = ex_id; cat_upd := cat_upd + 1;
    ELSE INSERT INTO clientes (nombre, nit) VALUES (key_val, row.nit); cat_ins := cat_ins + 1; END IF;
  END LOOP;

  FOR row IN SELECT * FROM jsonb_to_recordset(payload->'proveedores') AS x(nombre text) LOOP
    key_val := trim(coalesce(row.nombre,''));
    IF key_val = '' THEN CONTINUE; END IF;
    SELECT id INTO ex_id FROM proveedores WHERE nombre = key_val;
    IF NOT FOUND THEN INSERT INTO proveedores (nombre) VALUES (key_val); cat_ins := cat_ins + 1; END IF;
  END LOOP;

  FOR row IN SELECT * FROM jsonb_to_recordset(payload->'productos') AS x(nombre text, nandina text) LOOP
    key_val := trim(coalesce(row.nombre,''));
    IF key_val = '' THEN CONTINUE; END IF;
    SELECT id INTO ex_id FROM productos WHERE nombre = key_val;
    IF FOUND THEN UPDATE productos SET nandina = row.nandina WHERE id = ex_id; cat_upd := cat_upd + 1;
    ELSE INSERT INTO productos (nombre, nandina) VALUES (key_val, row.nandina); cat_ins := cat_ins + 1; END IF;
  END LOOP;

  FOR row IN SELECT * FROM jsonb_to_recordset(payload->'aduanas') AS x(codigo text, nombre text, tipo text, ciudad text) LOOP
    key_val := trim(coalesce(row.codigo,''));
    IF key_val = '' THEN CONTINUE; END IF;
    SELECT id INTO ex_id FROM aduanas WHERE codigo = key_val;
    IF FOUND THEN UPDATE aduanas SET nombre=row.nombre, tipo=row.tipo, ciudad=row.ciudad WHERE id=ex_id; cat_upd := cat_upd + 1;
    ELSE INSERT INTO aduanas (codigo, nombre, tipo, ciudad) VALUES (key_val, row.nombre, row.tipo, row.ciudad); cat_ins := cat_ins + 1; END IF;
  END LOOP;

  FOR row IN SELECT * FROM jsonb_to_recordset(payload->'paises') AS x(nombre text, codigo_iso2 text) LOOP
    key_val := trim(coalesce(row.nombre,''));
    IF key_val = '' THEN CONTINUE; END IF;
    SELECT id INTO ex_id FROM paises WHERE nombre = key_val;
    IF FOUND THEN UPDATE paises SET codigo_iso2 = row.codigo_iso2 WHERE id = ex_id; cat_upd := cat_upd + 1;
    ELSE BEGIN INSERT INTO paises (nombre, codigo_iso2) VALUES (key_val, coalesce(row.codigo_iso2, upper(left(key_val,2)))); cat_ins := cat_ins + 1; EXCEPTION WHEN unique_violation THEN NULL; END; END IF;
  END LOOP;

  FOR row IN SELECT * FROM jsonb_to_recordset(payload->'incoterms') AS x(codigo text, descripcion text) LOOP
    key_val := trim(coalesce(row.codigo,''));
    IF key_val = '' THEN CONTINUE; END IF;
    SELECT id INTO ex_id FROM incoterms WHERE codigo = key_val;
    IF FOUND THEN UPDATE incoterms SET descripcion = row.descripcion WHERE id = ex_id; cat_upd := cat_upd + 1;
    ELSE INSERT INTO incoterms (codigo, descripcion) VALUES (key_val, coalesce(row.descripcion, key_val)); cat_ins := cat_ins + 1; END IF;
  END LOOP;

  FOR row IN SELECT * FROM jsonb_to_recordset(payload->'transportes') AS x(nombre text) LOOP
    key_val := trim(coalesce(row.nombre,''));
    IF key_val = '' THEN CONTINUE; END IF;
    SELECT id INTO ex_id FROM transportes WHERE nombre = key_val;
    IF NOT FOUND THEN INSERT INTO transportes (nombre) VALUES (key_val); cat_ins := cat_ins + 1; END IF;
  END LOOP;

  -- 2. Rebuild lookup maps
  CREATE TEMP TABLE _lk_cl ON COMMIT DROP AS SELECT id, nombre FROM clientes;
  CREATE TEMP TABLE _lk_pr ON COMMIT DROP AS SELECT id, nombre FROM proveedores;
  CREATE TEMP TABLE _lk_pd ON COMMIT DROP AS SELECT id, nombre FROM productos;
  CREATE TEMP TABLE _lk_ad ON COMMIT DROP AS SELECT id, nombre FROM aduanas;
  CREATE TEMP TABLE _lk_pa ON COMMIT DROP AS SELECT id, nombre FROM paises;
  CREATE TEMP TABLE _lk_in ON COMMIT DROP AS SELECT id, codigo FROM incoterms;
  CREATE TEMP TABLE _lk_tr ON COMMIT DROP AS SELECT id, nombre FROM transportes;

  -- 3. Procesar detalles
  FOR row IN SELECT * FROM jsonb_to_recordset(payload->'detalles') AS x(
    dim_dam text, importador text, importador_nit text, fecha text,
    producto text, aduana text, proveedor text, pais_procedencia text,
    us_unitario numeric, us_precio_marcador numeric, cantidad_m3 numeric,
    incoterm text, transporte text, tarifa_flete_usd_m3 numeric,
    tramo_flete text, crt text, modalidad_despacho text, lugar_entrega text, uso text
  ) LOOP
    v_dim_dam := trim(coalesce(row.dim_dam, ''));
    IF v_dim_dam = '' THEN det_err := det_err + 1; CONTINUE; END IF;

    -- Lookup or auto-create
    SELECT id INTO cid FROM _lk_cl WHERE nombre = trim(row.importador);
    IF NOT FOUND AND trim(row.importador) != '' THEN
      INSERT INTO clientes (nombre, nit) VALUES (trim(row.importador), row.importador_nit) RETURNING id INTO cid;
      INSERT INTO _lk_cl (id, nombre) VALUES (cid, trim(row.importador));
    END IF;

    SELECT id INTO prid FROM _lk_pr WHERE nombre = trim(row.proveedor);
    IF NOT FOUND AND trim(row.proveedor) != '' THEN
      INSERT INTO proveedores (nombre) VALUES (trim(row.proveedor)) RETURNING id INTO prid;
      INSERT INTO _lk_pr (id, nombre) VALUES (prid, trim(row.proveedor));
    END IF;

    SELECT id INTO pdid FROM _lk_pd WHERE nombre = trim(row.producto);
    IF NOT FOUND AND trim(row.producto) != '' THEN
      INSERT INTO productos (nombre, nandina) VALUES (trim(row.producto), '27101921') RETURNING id INTO pdid;
      INSERT INTO _lk_pd (id, nombre) VALUES (pdid, trim(row.producto));
    END IF;

    SELECT id INTO adid FROM _lk_ad WHERE nombre = trim(row.aduana);
    IF NOT FOUND AND trim(row.aduana) != '' THEN
      INSERT INTO aduanas (codigo, nombre, tipo, ciudad) VALUES (upper(left(trim(row.aduana),3)), trim(row.aduana), 'Frontera', '') RETURNING id INTO adid;
      INSERT INTO _lk_ad (id, nombre) VALUES (adid, trim(row.aduana));
    END IF;

    SELECT id INTO paid FROM _lk_pa WHERE nombre = trim(row.pais_procedencia);
    IF NOT FOUND AND trim(row.pais_procedencia) != '' THEN
      INSERT INTO paises (nombre, codigo_iso2) VALUES (trim(row.pais_procedencia), upper(left(trim(row.pais_procedencia),2))) RETURNING id INTO paid;
      INSERT INTO _lk_pa (id, nombre) VALUES (paid, trim(row.pais_procedencia));
    END IF;

    SELECT id INTO incid FROM _lk_in WHERE codigo = upper(left(trim(row.incoterm),3));
    IF NOT FOUND AND trim(row.incoterm) != '' THEN
      INSERT INTO incoterms (codigo, descripcion) VALUES (upper(left(trim(row.incoterm),3)), trim(row.incoterm)) RETURNING id INTO incid;
      INSERT INTO _lk_in (id, codigo) VALUES (incid, upper(left(trim(row.incoterm),3)));
    END IF;

    SELECT id INTO trid FROM _lk_tr WHERE nombre = trim(row.transporte);
    IF NOT FOUND AND trim(row.transporte) != '' THEN
      INSERT INTO transportes (nombre) VALUES (trim(row.transporte)) RETURNING id INTO trid;
      INSERT INTO _lk_tr (id, nombre) VALUES (trid, trim(row.transporte));
    END IF;

    SELECT id INTO ex_id FROM detalles WHERE dim_dam = v_dim_dam;
    IF FOUND THEN
      UPDATE detalles SET
        fecha = CASE WHEN row.fecha ~ '^\d{4}-\d{2}-\d{2}' THEN row.fecha::date ELSE NULL END,
        cliente_id = cid, proveedor_id = prid, producto_id = pdid,
        aduana_id = adid, pais_procedencia_id = paid, incoterm_id = incid, transporte_id = trid,
        us_unitario = coalesce(row.us_unitario, 0),
        us_precio_marcador = coalesce(row.us_precio_marcador, 0),
        cantidad = coalesce(row.cantidad_m3, 0),
        tarifa_flete = coalesce(row.tarifa_flete_usd_m3, 0),
        tramo_flete = trim(row.tramo_flete), crt = trim(row.crt),
        modalidad_despacho = trim(row.modalidad_despacho),
        lugar_entrega = trim(row.lugar_entrega), uso = trim(row.uso)
      WHERE id = ex_id;
      det_upd := det_upd + 1;
    ELSE
      INSERT INTO detalles (
        dim_dam, fecha, cliente_id, proveedor_id, producto_id, aduana_id,
        pais_procedencia_id, incoterm_id, transporte_id,
        us_unitario, us_precio_marcador, cantidad, tarifa_flete,
        tramo_flete, crt, modalidad_despacho, lugar_entrega, uso
      ) VALUES (
        v_dim_dam,
        CASE WHEN row.fecha ~ '^\d{4}-\d{2}-\d{2}' THEN row.fecha::date ELSE NULL END,
        cid, prid, pdid, adid, paid, incid, trid,
        coalesce(row.us_unitario, 0), coalesce(row.us_precio_marcador, 0),
        coalesce(row.cantidad_m3, 0), coalesce(row.tarifa_flete_usd_m3, 0),
        trim(row.tramo_flete), trim(row.crt), trim(row.modalidad_despacho),
        trim(row.lugar_entrega), trim(row.uso)
      );
      det_ins := det_ins + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'catalogos', jsonb_build_object('insertados', cat_ins, 'actualizados', cat_upd),
    'detalles', jsonb_build_object('insertados', det_ins, 'actualizados', det_upd, 'errores', det_err)
  );
END;
$$;

-- Fix: export_excel_data no tiene columna id en el subquery
CREATE OR REPLACE FUNCTION export_excel_data()
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  result jsonb;
BEGIN
  SELECT jsonb_build_object(
    'clientes', (SELECT jsonb_agg(row_to_json(t) ORDER BY nombre) FROM (SELECT nombre, nit FROM clientes ORDER BY nombre) t),
    'proveedores', (SELECT jsonb_agg(row_to_json(t) ORDER BY nombre) FROM (SELECT nombre FROM proveedores ORDER BY nombre) t),
    'productos', (SELECT jsonb_agg(row_to_json(t) ORDER BY nombre) FROM (SELECT nombre, nandina FROM productos ORDER BY nombre) t),
    'aduanas', (SELECT jsonb_agg(row_to_json(t) ORDER BY codigo) FROM (SELECT codigo, nombre, tipo, ciudad FROM aduanas ORDER BY codigo) t),
    'paises', (SELECT jsonb_agg(row_to_json(t) ORDER BY nombre) FROM (SELECT nombre, codigo_iso2 FROM paises ORDER BY nombre) t),
    'incoterms', (SELECT jsonb_agg(row_to_json(t) ORDER BY codigo) FROM (SELECT codigo, descripcion FROM incoterms ORDER BY codigo) t),
    'transportes', (SELECT jsonb_agg(row_to_json(t) ORDER BY nombre) FROM (SELECT nombre FROM transportes ORDER BY nombre) t),
    'detalles', (SELECT jsonb_agg(row_to_json(t) ORDER BY dim_dam NULLS LAST) FROM (
      SELECT d.dim_dam, cl.nombre as importador, cl.nit as importador_nit,
        d.fecha, prod.nombre as producto, a.nombre as aduana,
        pr.nombre as proveedor, p.nombre as pais_procedencia,
        d.us_unitario, d.us_precio_marcador, d.cantidad as cantidad_m3,
        inc.codigo as incoterm, t.nombre as transporte,
        d.tarifa_flete as tarifa_flete_usd_m3, d.tramo_flete,
        d.crt, d.modalidad_despacho, d.lugar_entrega, d.uso
      FROM detalles d
      LEFT JOIN clientes cl ON cl.id = d.cliente_id
      LEFT JOIN proveedores pr ON pr.id = d.proveedor_id
      LEFT JOIN productos prod ON prod.id = d.producto_id
      LEFT JOIN aduanas a ON a.id = d.aduana_id
      LEFT JOIN paises p ON p.id = d.pais_procedencia_id
      LEFT JOIN incoterms inc ON inc.id = d.incoterm_id
      LEFT JOIN transportes t ON t.id = d.transporte_id
      ORDER BY d.dim_dam NULLS LAST
    ) t)
  ) INTO result;
  RETURN result;
END;
$$;
GRANT EXECUTE ON FUNCTION export_excel_data TO anon, authenticated;
GRANT EXECUTE ON FUNCTION import_excel_data TO anon, authenticated;
