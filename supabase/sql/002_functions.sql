-- RPC Functions — reemplazan los endpoints Express
-- Ejecutar en Supabase SQL Editor después del schema

-- ==================== GRACO FILTERS ====================
CREATE OR REPLACE FUNCTION get_graco_filters()
RETURNS jsonb
LANGUAGE sql STABLE
AS $$
  SELECT jsonb_build_object(
    'mes', (SELECT jsonb_agg(ml ORDER BY mn) FROM (
      SELECT DISTINCT mn, ml FROM (
        SELECT EXTRACT(MONTH FROM fecha)::int as mn,
          CASE EXTRACT(MONTH FROM fecha)::int
            WHEN 1 THEN 'Enero' WHEN 2 THEN 'Febrero' WHEN 3 THEN 'Marzo'
            WHEN 4 THEN 'Abril' WHEN 5 THEN 'Mayo' WHEN 6 THEN 'Junio'
            WHEN 7 THEN 'Julio'
          END as ml
        FROM detalles WHERE fecha IS NOT NULL
      ) sub
    ) t),
    'empresa', (SELECT jsonb_agg(nombre ORDER BY nombre) FROM clientes),
    'proveedor', (SELECT jsonb_agg(nombre ORDER BY nombre) FROM proveedores),
    'procedencia', (SELECT jsonb_agg(nombre ORDER BY nombre) FROM paises),
    'producto', (SELECT jsonb_agg(nombre ORDER BY nombre) FROM productos),
    'aduana', (SELECT jsonb_agg(nombre ORDER BY nombre) FROM aduanas)
  );
$$;

-- ==================== GRACO DATA ====================
CREATE OR REPLACE FUNCTION get_graco_data(
  _mes text DEFAULT NULL,
  _empresa text DEFAULT NULL,
  _proveedor text DEFAULT NULL,
  _procedencia text DEFAULT NULL,
  _producto text DEFAULT NULL,
  _aduana text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_kpis jsonb;
  v_precio_empresa jsonb;
  v_vol_empresa jsonb;
  v_share_proveedor jsonb;
  v_vol_procedencia jsonb;
  v_flete_tramo jsonb;
  v_precio_empresa_mes jsonb;
BEGIN
  -- Temp table with filtered data
  CREATE TEMP TABLE IF NOT EXISTS _filtered_graco ON COMMIT DROP AS
  SELECT d.*, cl.nombre as client_nom, pr.nombre as prov_nom,
         p.nombre as pais_nom, prod.nombre as prod_nom, a.nombre as adu_nom
  FROM detalles d
  LEFT JOIN clientes cl ON cl.id = d.cliente_id
  LEFT JOIN proveedores pr ON pr.id = d.proveedor_id
  LEFT JOIN productos prod ON prod.id = d.producto_id
  LEFT JOIN aduanas a ON a.id = d.aduana_id
  LEFT JOIN paises p ON p.id = d.pais_procedencia_id
  WHERE (_producto IS NULL OR prod.nombre = ANY(string_to_array(_producto,',')))
    AND (_mes IS NULL OR EXTRACT(MONTH FROM d.fecha)::text = ANY(string_to_array(_mes,',')))
    AND (_empresa IS NULL OR cl.nombre = ANY(string_to_array(_empresa,',')))
    AND (_proveedor IS NULL OR pr.nombre = ANY(string_to_array(_proveedor,',')))
    AND (_procedencia IS NULL OR p.nombre = ANY(string_to_array(_procedencia,',')))
    AND (_aduana IS NULL OR a.nombre = ANY(string_to_array(_aduana,',')));

  -- KPIs
  SELECT jsonb_build_object(
    'num_operaciones', COUNT(*)::int,
    'importadores_activos', COUNT(DISTINCT client_nom)::int,
    'precio_marcador', ROUND(COALESCE(AVG(NULLIF(us_precio_marcador,0)),0), 2),
    'precio_pond', ROUND(COALESCE(AVG(NULLIF(us_unitario,0)),0), 2),
    'volumen_total', ROUND(COALESCE(SUM(cantidad),0), 2),
    'tarifa_flete_prom', ROUND(COALESCE(AVG(NULLIF(tarifa_flete,0)),0), 2)
  ) INTO v_kpis FROM _filtered_graco;

  -- Precio por empresa
  SELECT jsonb_object_agg(client_nom, ROUND(val,2))
  INTO v_precio_empresa
  FROM (
    SELECT client_nom, AVG(NULLIF(us_unitario,0)) as val FROM _filtered_graco
    WHERE client_nom IS NOT NULL GROUP BY client_nom ORDER BY val DESC LIMIT 7
  ) t;

  -- Volumen por empresa
  SELECT jsonb_object_agg(client_nom, ROUND(val,2))
  INTO v_vol_empresa
  FROM (
    SELECT client_nom, SUM(cantidad) as val FROM _filtered_graco
    WHERE client_nom IS NOT NULL GROUP BY client_nom ORDER BY val DESC LIMIT 7
  ) t;

  -- Share por proveedor
  SELECT jsonb_object_agg(prov_nom, ROUND(val,2))
  INTO v_share_proveedor
  FROM (
    SELECT prov_nom, SUM(cantidad) as val FROM _filtered_graco
    WHERE prov_nom IS NOT NULL GROUP BY prov_nom ORDER BY val DESC LIMIT 7
  ) t;

  -- Volumen por procedencia
  SELECT jsonb_object_agg(pais_nom, ROUND(val,2))
  INTO v_vol_procedencia
  FROM (
    SELECT pais_nom, SUM(cantidad) as val FROM _filtered_graco
    WHERE pais_nom IS NOT NULL GROUP BY pais_nom ORDER BY val DESC
  ) t;

  -- Flete por tramo
  SELECT jsonb_object_agg(tramo_flete, ROUND(val,2))
  INTO v_flete_tramo
  FROM (
    SELECT tramo_flete, AVG(NULLIF(tarifa_flete,0)) as val FROM _filtered_graco
    WHERE tramo_flete IS NOT NULL AND tramo_flete != '' GROUP BY tramo_flete ORDER BY val DESC LIMIT 7
  ) t;

  -- Precio por empresa por mes
  SELECT jsonb_agg(jsonb_build_object('empresa', client_nom, 'mes', mes, 'valor', ROUND(val,2)))
  INTO v_precio_empresa_mes
  FROM (
    SELECT client_nom, EXTRACT(MONTH FROM fecha)::int as mes,
           AVG(NULLIF(us_unitario,0)) as val
    FROM _filtered_graco WHERE client_nom IS NOT NULL
    GROUP BY client_nom, mes ORDER BY client_nom, mes
  ) t;

  DROP TABLE IF EXISTS _filtered_graco;

  RETURN jsonb_build_object(
    'kpis', v_kpis,
    'precio_empresa', COALESCE(v_precio_empresa, '{}'::jsonb),
    'vol_empresa', COALESCE(v_vol_empresa, '{}'::jsonb),
    'share_proveedor', COALESCE(v_share_proveedor, '{}'::jsonb),
    'vol_procedencia', COALESCE(v_vol_procedencia, '{}'::jsonb),
    'flete_tramo', COALESCE(v_flete_tramo, '{}'::jsonb),
    'precio_empresa_mes', COALESCE(v_precio_empresa_mes, '[]'::jsonb)
  );
END;
$$;

-- ==================== FUTURA DATA ====================
CREATE OR REPLACE FUNCTION get_futura_data(
  _mes text DEFAULT NULL,
  _importador text DEFAULT NULL,
  _proveedor text DEFAULT NULL,
  _pais_origen text DEFAULT NULL,
  _producto text DEFAULT NULL,
  _aduana text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_kpis jsonb;
  v_monthly jsonb;
  v_cif_pais jsonb;
  v_cif_importador jsonb;
  v_vol_importador jsonb;
  v_precio_importador jsonb;
BEGIN
  CREATE TEMP TABLE IF NOT EXISTS _filtered_futura ON COMMIT DROP AS
  SELECT d.*, cl.nombre as client_nom, pr.nombre as prov_nom,
         p.nombre as pais_nom, prod.nombre as prod_nom, a.nombre as adu_nom
  FROM detalles d
  LEFT JOIN clientes cl ON cl.id = d.cliente_id
  LEFT JOIN proveedores pr ON pr.id = d.proveedor_id
  LEFT JOIN productos prod ON prod.id = d.producto_id
  LEFT JOIN aduanas a ON a.id = d.aduana_id
  LEFT JOIN paises p ON p.id = d.pais_procedencia_id
  WHERE (_producto IS NULL OR prod.nombre = ANY(string_to_array(_producto,',')))
    AND (_mes IS NULL OR EXTRACT(MONTH FROM d.fecha)::text = ANY(string_to_array(_mes,',')))
    AND (_importador IS NULL OR cl.nombre = ANY(string_to_array(_importador,',')))
    AND (_proveedor IS NULL OR pr.nombre = ANY(string_to_array(_proveedor,',')))
    AND (_pais_origen IS NULL OR p.nombre = ANY(string_to_array(_pais_origen,',')))
    AND (_aduana IS NULL OR a.nombre = ANY(string_to_array(_aduana,',')));

  -- KPIs
  SELECT jsonb_build_object(
    'total_operaciones', COUNT(*)::int,
    'total_cif', ROUND(COALESCE(SUM(NULLIF(us_unitario,0) * cantidad),0), 2),
    'total_fob', ROUND(COALESCE(SUM(NULLIF(us_unitario,0) * cantidad * 0.93),0), 2),
    'volumen_total', ROUND(COALESCE(SUM(cantidad),0), 2),
    'importadores', COUNT(DISTINCT client_nom)::int,
    'paises_origen', COUNT(DISTINCT pais_nom)::int
  ) INTO v_kpis FROM _filtered_futura;

  -- Monthly ops by company
  SELECT jsonb_object_agg(client_nom,
    jsonb_build_object(
      'ene', COALESCE(ene,0), 'feb', COALESCE(feb,0), 'mar', COALESCE(mar,0),
      'abr', COALESCE(abr,0), 'may', COALESCE(may,0), 'jun', COALESCE(jun,0),
      'jul', COALESCE(jul,0)
    )
  ) INTO v_monthly
  FROM (
    SELECT client_nom,
      SUM(CASE WHEN EXTRACT(MONTH FROM fecha)=1 THEN 1 ELSE 0 END)::int as ene,
      SUM(CASE WHEN EXTRACT(MONTH FROM fecha)=2 THEN 1 ELSE 0 END)::int as feb,
      SUM(CASE WHEN EXTRACT(MONTH FROM fecha)=3 THEN 1 ELSE 0 END)::int as mar,
      SUM(CASE WHEN EXTRACT(MONTH FROM fecha)=4 THEN 1 ELSE 0 END)::int as abr,
      SUM(CASE WHEN EXTRACT(MONTH FROM fecha)=5 THEN 1 ELSE 0 END)::int as may,
      SUM(CASE WHEN EXTRACT(MONTH FROM fecha)=6 THEN 1 ELSE 0 END)::int as jun,
      SUM(CASE WHEN EXTRACT(MONTH FROM fecha)=7 THEN 1 ELSE 0 END)::int as jul
    FROM _filtered_futura WHERE client_nom IS NOT NULL
    GROUP BY client_nom
  ) t;

  -- CIF by country
  SELECT jsonb_object_agg(pais_nom, ROUND(val,2))
  INTO v_cif_pais
  FROM (
    SELECT pais_nom, SUM(NULLIF(us_unitario,0) * cantidad) as val FROM _filtered_futura
    WHERE pais_nom IS NOT NULL GROUP BY pais_nom ORDER BY val DESC
  ) t;

  -- CIF by importer top 7
  SELECT jsonb_object_agg(client_nom, ROUND(val,2))
  INTO v_cif_importador
  FROM (
    SELECT client_nom, SUM(NULLIF(us_unitario,0) * cantidad) as val FROM _filtered_futura
    WHERE client_nom IS NOT NULL GROUP BY client_nom ORDER BY val DESC LIMIT 7
  ) t;

  -- Volume by importer top 7
  SELECT jsonb_object_agg(client_nom, ROUND(val,2))
  INTO v_vol_importador
  FROM (
    SELECT client_nom, SUM(cantidad) as val FROM _filtered_futura
    WHERE client_nom IS NOT NULL GROUP BY client_nom ORDER BY val DESC LIMIT 7
  ) t;

  -- Avg price by importer top 7
  SELECT jsonb_object_agg(client_nom, ROUND(val,2))
  INTO v_precio_importador
  FROM (
    SELECT client_nom, AVG(NULLIF(us_unitario,0)) as val FROM _filtered_futura
    WHERE client_nom IS NOT NULL GROUP BY client_nom ORDER BY val DESC LIMIT 7
  ) t;

  DROP TABLE IF EXISTS _filtered_futura;

  RETURN jsonb_build_object(
    'kpis', v_kpis,
    'monthly_ops', COALESCE(v_monthly, '{}'::jsonb),
    'cif_pais', COALESCE(v_cif_pais, '{}'::jsonb),
    'cif_importador', COALESCE(v_cif_importador, '{}'::jsonb),
    'vol_importador', COALESCE(v_vol_importador, '{}'::jsonb),
    'precio_importador', COALESCE(v_precio_importador, '{}'::jsonb)
  );
END;
$$;

-- Permisos para el rol anon (frontend)
GRANT EXECUTE ON FUNCTION get_graco_filters TO anon, authenticated;
GRANT EXECUTE ON FUNCTION get_graco_data TO anon, authenticated;
GRANT EXECUTE ON FUNCTION get_futura_data TO anon, authenticated;
