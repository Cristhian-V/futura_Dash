# Dashboard de Importaciones de Combustible — Bolivia 2026

Panel de visualización para importaciones de diésel (NANDINA 27101921) y gasolina 90 (NANDINA 27101220), con gráficos interactivos en D3.js.

## Arquitectura

```
docker compose up -d --build
```

| Servicio  | Tecnología        | Puerto    |
|-----------|-------------------|-----------|
| Frontend  | Nginx (HTML/CSS/D3.js) | 8088      |
| Backend   | Express.js        | 4000      |
| Base de datos | PostgreSQL 16  | 5432      |

## Requisitos

- Docker y Docker Compose
- Archivo Excel `DASHGRACO-FUTURAMA.xlsx` en la raíz del proyecto

## Variables de entorno

Copiar `.env.example` a `.env` y configurar:

| Variable         | Descripción               | Default          |
|------------------|---------------------------|------------------|
| POSTGRES_USER    | Usuario de PostgreSQL     | diesel_admin     |
| POSTGRES_PASSWORD| Contraseña de PostgreSQL  | —                |
| POSTGRES_DB      | Nombre de la base de datos| diesel_imports   |
| POSTGRES_HOST    | Host de la BD             | db               |
| POSTGRES_PORT    | Puerto de PostgreSQL      | 5432             |
| BACKEND_PORT     | Puerto del backend        | 4000             |

## Inicio rápido

```bash
# Levantar todos los servicios
npm run docker:up

# Ver logs
npm run docker:logs

# Detener servicios
npm run docker:down
```

## Desarrollo local (sin Docker)

```bash
npm install
npm run build   # extrae datos del Excel
npm run dev     # inicia servidor en http://localhost:3000
```

## Funcionalidades

- KPIs: precio marcador, precio promedio, total CIF, volumen, operaciones, importadores
- Gráfico de frecuencia mensual por empresa
- Benchmarking de precio promedio por importador
- Volumen total por importador (M³)
- Market share por proveedor (donut)
- Volumen por procedencia (donut)
- Valor CIF por país de origen (donut)
- Tarifa de flete promedio por tramo
- Filtros por mes, importador, proveedor, procedencia y aduana
- Exportación e importación de Excel
- Pestañas para alternar entre Diésel y Gasolina 90
# futura_Dash
# futura_Dash
# futura_Dash
# futura_Dash
