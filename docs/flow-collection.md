# Recolección de caudales

`collect-flows-hourly` ejecuta `collect-flows` al minuto 5 de cada hora.
Desde el 27 de noviembre de 2026 el colector usa dos servicios de datos
que publican observaciones de la red hidrométrica DGA en m³/s.

- Caudal App ofrece acceso público mediante MCP. El colector consulta
  `list_rivers` y, cuando falta en el listado, la ficha de San Pedro.
  Usa `current.caudal` y `current.timestamp`. La interfaz de Caudal presenta
  ese timestamp como hora local chilena. Cuando viene sin zona, KayakLog
  aplica el calendario de Santiago y descarta horas ambiguas por el cambio
  de horario. Las fechas con offset se conservan como instantes absolutos.
  [Documentación de Caudal App](https://caudalapp.cl/llms-full.txt)
- Chile Water Levels publica series regionales con la hora de medición por
  estación. El colector toma solo caudales observados con código BNA y descarta
  estimaciones, lecturas sin confirmar y alturas de agua.
  [Fuentes y datos de Chile Water Levels](https://chilewaterlevels.com/llms-full.txt)

Cada ejecución guarda en `flow_readings` la observación más reciente disponible
por estación, hasta 24 horas de antigüedad. La clave es estación y hora de
medición. Un reintento con la misma observación conserva un solo registro.
Ante un conflicto se preserva la medición real guardada. Si la fila previa
era un ejemplo, se sustituye por la observación.
Solo se admiten correspondencias por estación. Para los códigos incompletos
de Caudal y los dos verificadores discrepantes de Carhuello y Liucura se
comprueban también las coordenadas. Un medidor río arriba puede tener un
caudal muy distinto al del tramo registrado en KayakLog.

La respuesta incluye `collected` (estaciones con una observación aceptada),
`fresh` (observación de hasta seis horas), `missing` (estaciones sin una
observación aceptada) y el resultado por proveedor. Si ambas fuentes quedan
sin datos frescos la función devuelve HTTP 503. Si falla la escritura,
devuelve HTTP 500. El tablero conserva la última medición disponible.

## Incidentes del visor anterior

El 27 de noviembre de 2026 HIDROlínea empezó a mostrar al colector una
verificación humana. La última recolección anterior al corte había sido el
26 a las 17:00 de Chile. Tras probar la sustitución en desarrollo, se
desplegó en producción. La primera ejecución del nuevo colector devolvió
HTTP 200. El tablero de producción entregó lecturas de menos de seis horas
para 12 de las 25 estaciones, entre ellas Fuy y ambas del Trancura. San Pedro
tenía una medición de esa mañana. El Maipo en El Ingenio y el Baker en el
desagüe del lago Bertrand seguían sin observaciones recientes verificables.

El 30 de noviembre, la API regional de Chile Water Levels publicaba caudales
con `via: goes` (satélite NOAA GOES) y `via: scrape`. En esas respuestas el
código BNA figura en la estación y pueden faltar los indicadores de calidad
del formato anterior. El colector descartaba ambas variantes. Ahora admite
ese formato para las estaciones verificadas, comprueba estado de transmisión,
excluye caudales derivados y usa la hora de medición. En Panguipulli comprueba
también los avisos de transmisión de cada estación. El tablero de producción
pasó de 13 a 17 estaciones con mediciones de hasta seis horas. El Ingenio
volvió a mostrar la medición del 30 de noviembre a las 11:48 de Santiago
(218,489 m³/s). [API regional del Maipo](https://chilewaterlevels.com/maipo/api/data)

En la ejecución automática de las 13:05 del mismo día quedaron pendientes
Lonquimay, Laja en Tucapel 2, Gol Gol en Puente Nº 2, Palena en la Frontera,
Cisnes en Puerto Cisnes, Baker en el desagüe del lago Bertrand, Bravo y Mayer.
La capa de monitoreo del MOP tenía en los ocho registros el estado `ERROR`,
sin caudal ni hora de observación.
[Capa de monitoreo del MOP](https://services3.arcgis.com/aSoEm9TBK2shtWjP/ArcGIS/rest/services/DGA_MONITOREO_CAUCE/FeatureServer/0)

El catálogo satelital NOAA HADS ofrece una pista para cuatro de ellas.
Por nombre y ubicación, corresponden a Baker en Bertrand (`56A22A60`),
Mayer (`56B362DC`), Bravo (`56B45BA0`) y Cisnes (`56A497F2`). HADS
las incluye entre las transmisiones sin decodificación. Para incorporar una
lectura de esos transmisores falta identificar la hora de medición y el canal
de caudal con su unidad, o disponer de nivel y curva de descarga vigente de la
estación. El catálogo por sí solo no proporciona el caudal.
[Catálogo HADS](https://hads.ncep.noaa.gov/nowant.shtml)

El 28 de octubre de 2026 la DGA comenzó a responder HTTP 403 al identificador
HTTP que usaba el colector. El 2 de noviembre se verificó que el visor seguía
funcionando en un navegador y que el formato compatible del User-Agent,
identificado explícitamente como KayakLog, permitía nuevamente la consulta.
El ajuste se probó en desarrollo con 24 estaciones recuperadas y sin errores
de escritura antes de desplegarse en producción. Bravo no entregaba datos.
La ejecución de recuperación en producción terminó con HTTP 200 en 84 segundos:
24 lecturas, ninguna estación omitida por tiempo y ningún error de escritura.

Además, `flow_board` y `flow_station_detail` ahora conservan la última lectura
cuando queda fuera de sus ventanas de 26 horas y 7 días. No se cambia su fecha
ni se crean mediciones de reemplazo. La app muestra un aviso de antigüedad
después de 6 horas y oculta la clasificación y tendencia actuales.

Para aplicar la corrección de consultas a una base existente, usar únicamente
`supabase/flow_board_last_reading.sql`, primero en desarrollo. Es reaplicable y
mantiene RLS y los contratos de las RPC. No ejecutar `river_flows.sql` completo
sobre una base existente.

Validación local:

```sh
npm test
npx tsc --noEmit
npx expo export --platform ios --output-dir /tmp/kayaklog-flow-fix-export
```

La prueba SQL `supabase/tests/flow_board_last_reading.sql` se ejecuta en una
base de desarrollo después de la corrección. Crea casos temporales y revierte
la transacción completa al terminar.

Si vuelven a desaparecer las actualizaciones, revisar la última fecha por
estación y las respuestas de `net._http_response` antes de tocar la app. Un
HTTP 200 del tablero no demuestra que el colector esté recibiendo datos nuevos.
La consulta pública de alertas ArcGIS de DGA no es un reemplazo directo: durante
este incidente devolvía ceros para las estaciones del catálogo.
