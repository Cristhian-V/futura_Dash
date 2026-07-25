# Dashboard Combustible — Supabase + Vercel

**No necesitás GitHub.** Todo se hace desde la terminal y los paneles web.

## Arquitectura

```
┌──────────────┐      ┌──────────────┐      ┌──────────────┐
│   Vercel     │─────▶│   Supabase    │─────▶│  PostgreSQL  │
│  index.html  │ RPC  │  PostgREST    │      │   tus datos  │
│  (estático)  │      │  + Functions  │      │              │
└──────────────┘      └──────────────┘      └──────────────┘
     gratis               gratis               500 MB
```

---

## Paso 1 — Crear proyecto Supabase (2 min)

1. Entrá a https://supabase.com → **Start your project**
2. Iniciá sesión con GitHub (crea cuenta si no tenés)
3. Click en **New project**
4. Completá:
   - **Name:** `diesel-dashboard`
   - **Database Password:** generá una y guardala
   - **Region:** South America (São Paulo) o US East
5. Click **Create project** (tarda ~2 min en crearse)

Anotá estos dos valores (están en Settings → API):
- **Project URL:** `https://xxxxxxxxxxxx.supabase.co`
- **anon public key:** (string larga que empieza con `eyJ...`)

También necesitás la **service_role key** (mismo lugar) para el seed. Esta es secreta.

---

## Paso 2 — Crear tablas y funciones SQL (2 min)

1. En el panel de Supabase, menú izquierdo → **SQL Editor**
2. Click **New query**
3. Abrí el archivo `sql/001_schema.sql` de este proyecto, copiá TODO el contenido, pegalo en el editor y ejecutá con **Run** (Ctrl+Enter)
4. Click **New query** otra vez
5. Abrí `sql/002_functions.sql`, copiá, pegá, ejecutá

Verificá: en el menú izquierdo → **Table Editor** deberías ver 8 tablas: `clientes`, `proveedores`, `productos`, `aduanas`, `paises`, `incoterms`, `transportes`, `detalles`.

---

## Paso 3 — Poblar la base de datos con los datos del Excel (1 min)

Desde esta misma carpeta `supabase/`:

```bash
# Instalar dependencias (solo la primera vez)
npm install @supabase/supabase-js xlsx

# Ejecutar el seed
SUPABASE_URL="https://xxxxxxxxxxxx.supabase.co" \
SUPABASE_KEY="tu_service_role_key" \
node seed-supabase.js
```

**Importante:** usar la **service_role key**, no la anon key.

Verás algo como:
```
Inserting aduanas...
Inserting 80 clientes...
Inserting 16 proveedores...
...
Done! 2094 detalles inserted.
```

---

## Paso 4 — Configurar el frontend (1 min)

1. Abrí `frontend/index.html`
2. Buscá estas líneas (están al principio del `<script>`):
```js
const SUPABASE_URL = 'https://TU_PROJECT_ID.supabase.co';
const SUPABASE_ANON_KEY = 'TU_ANON_KEY';
```
3. Reemplazá con tus valores reales (la **anon key**, no la service_role)

---

## Paso 5 — Publicar en Vercel (2 min)

**Sin GitHub**, directo desde la terminal:

```bash
# Instalar Vercel CLI (una sola vez)
npm i -g vercel

# Ir a la carpeta del frontend
cd supabase/frontend

# Desplegar
vercel
```

La primera vez te pide:
- Iniciar sesión (email o GitHub)
- Confirmar directorio (`frontend`)
- **No** linkear a proyecto existente
- Nombre del proyecto (enter para default)
- `--prod` si querés producción directa

Te da una URL tipo `https://diesel-dashboard.vercel.app`.

---

## Actualizar en el futuro

Si modificás `index.html`, solo repetí:
```bash
cd supabase/frontend
vercel --prod
```

Si los datos del Excel cambian, volvé a correr el seed (Paso 3).

---

## Endpoints RPC

| Función | Parámetros | Devuelve |
|---|---|---|
| `get_graco_filters()` | ninguno | `{mes: [...], empresa: [...], ...}` |
| `get_graco_data(...)` | `_mes, _empresa, _proveedor, _procedencia, _producto, _aduana` | KPIs + precio_empresa + vol_empresa + share_proveedor + vol_procedencia + flete_tramo + precio_empresa_mes |
| `get_futura_data(...)` | `_mes, _importador, _proveedor, _pais_origen, _producto, _aduana` | KPIs + monthly_ops + cif_pais + cif_importador + vol_importador + precio_importador |

---

## Costo

| Servicio | Capa gratuita | ¿Suficiente? |
|---|---|---|
| Supabase | 500 MB BD, 50K usuarios, 2 GB almacenamiento, 2 proyectos | ✓ |
| Vercel | Ancho de banda ilimitado, 100 GB, SSL, CDN | ✓ |

**Total: $0/mes.**
