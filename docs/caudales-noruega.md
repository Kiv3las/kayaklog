# Caudales de Noruega

La app ya trae las 714 estaciones noruegas que miden caudal en tiempo real: se
encuentran en el buscador, en el mapa y al anotar una bajada. Para que muestren
el número falta una clave gratis de NVE, el servicio de aguas de Noruega.

## Cómo está conectado

```
teléfono → función nve-flows (Supabase, guarda la clave) → HydAPI de NVE
```

- NVE pide una clave por cliente y limita las consultas de cada una. Dentro de
  la app cualquiera podría sacarla y gastarla, así que vive en el servidor.
- El teléfono pide juntas las estaciones que tiene a la vista, y no repite la
  consulta antes de 10 minutos.
- La función solo responde a quien inició sesión en KayakLog, y acepta hasta 40
  estaciones y 8 días por consulta.
- Se muestran valores medidos. NVE marca los que estima con otra estación o con
  la estadística, y esos se descartan.

De los ríos noruegos con logro tienen estación Rauma, Sogndal, Sjoa, Raundalselva,
Driva, Jori (en NVE, Jora), Ulvåa, Otta, Bøvra (Bøvri), Valldøla, Jostedøla, Utla,
Lærdalselva, Teigdalselva, Myrkdalselvi y Etna. Glomåga no tiene.

Mientras la clave no esté, las estaciones aparecen sin caudal. Una bajada anotada
en Noruega queda como "Caudal pendiente" y se completa sola cuando empiece a
funcionar, si no pasaron más de 30 días.

## Encenderlo

1. Pide la clave en <https://hydapi.nve.no/Users>: tu correo, aceptar las
   condiciones y "Create API-key". Es gratis. NVE no la vuelve a mostrar, así que
   guárdala en tu gestor de contraseñas.
2. En el panel de Supabase, en Edge Functions → Secrets, crea `NVE_API_KEY` con
   esa clave. Primero en `kayaklog-dev` y, cuando funcione, en producción.
3. Publica la función en el proyecto:

   ```bash
   npx supabase functions deploy nve-flows --project-ref <proyecto>
   ```

## Comprobar que responde

Pregunta en vivo por cinco estaciones al azar, con la clave en la variable de
entorno `NVE_API_KEY`:

```bash
node scripts/check-river-sources.mjs 5 nve
```

## Actualizar la lista de estaciones

Sale del mapa abierto de NVE y no necesita clave:

```bash
node scripts/build-river-catalog.mjs nve
```

Fuente: Norges vassdrags- og energidirektorat (NVE), licencia NLOD.
[Documentación de HydAPI](https://hydapi.nve.no/UserDocumentation/)
