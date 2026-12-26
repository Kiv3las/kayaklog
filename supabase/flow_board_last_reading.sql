-- 2026-11-02: conservar la última lectura durante una caída de la fuente DGA.
-- Reaplicable en dev y producción. Mantiene los contratos de ambas RPC,
-- sus permisos existentes y RLS (security invoker). No modifica mediciones.
-- Aplicar este archivo, no river_flows.sql completo, en proyectos existentes.

create or replace function public.flow_board()
returns jsonb
language sql
stable
security invoker
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'code', s.code,
    'name', s.name,
    'river_name', s.river_name,
    'region', s.region,
    'lat', s.lat,
    'lng', s.lng,
    'thr_medio', s.thr_medio,
    'thr_alto', s.thr_alto,
    'thr_crecida', s.thr_crecida,
    'is_sample', coalesce(r.latest_is_sample, false),
    'series', coalesce(r.series, '[]'::jsonb)
  ) order by s.sort_order), '[]'::jsonb)
  from public.flow_stations s
  left join lateral (
    select
      jsonb_agg(jsonb_build_array(extract(epoch from x.ts)::bigint, x.flow) order by x.ts) as series,
      -- flag de la ÚLTIMA lectura (lo que ve el usuario), no de la ventana
      (array_agg(x.is_sample order by x.ts desc))[1] as latest_is_sample
    from (
      select ts, flow, is_sample
      from public.flow_readings
      where station_code = s.code
        and ts >= now() - interval '26 hours'
      union all
      -- Dos búsquedas por el índice (station_code, ts), sin recorrer todo
      -- el historial. Las ventanas no se solapan, ni siquiera en el límite.
      select ts, flow, is_sample
      from (
        select ts, flow, is_sample
        from public.flow_readings
        where station_code = s.code
        order by ts desc
        limit 1
      ) last_known
      where ts < now() - interval '26 hours'
    ) x
  ) r on true
  where s.active
$$;

create or replace function public.flow_station_detail(p_code text)
returns jsonb
language sql
stable
security invoker
as $$
  with today as (select (now() at time zone 'America/Santiago')::date as d)
  select jsonb_build_object(
    'code', s.code,
    'name', s.name,
    'river_name', s.river_name,
    'region', s.region,
    'lat', s.lat,
    'lng', s.lng,
    'thr_medio', s.thr_medio,
    'thr_alto', s.thr_alto,
    'thr_crecida', s.thr_crecida,
    'has_flow_forecast', s.glofas_lat is not null,
    'hourly', coalesce((
      select jsonb_agg(jsonb_build_array(extract(epoch from r.ts)::bigint, r.flow) order by r.ts)
      from (
        select ts, flow
        from public.flow_readings
        where station_code = s.code and ts >= now() - interval '7 days'
        union all
        select ts, flow
        from (
          select ts, flow
          from public.flow_readings
          where station_code = s.code
          order by ts desc
          limit 1
        ) last_known
        where ts < now() - interval '7 days'
      ) r
    ), '[]'::jsonb),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_array(d.day, round(d.avg, 2), d.min, d.max) order by d.day)
      from (
        select (r.ts at time zone 'America/Santiago')::date as day,
               avg(r.flow) as avg, min(r.flow) as min, max(r.flow) as max
        from public.flow_readings r
        where r.station_code = s.code and r.ts >= now() - interval '400 days'
        group by 1
      ) d
    ), '[]'::jsonb),
    'forecast', coalesce((
      select jsonb_agg(jsonb_build_array(f.day, f.flow, f.precip_mm, f.temp_max) order by f.day)
      from public.flow_forecasts f, today
      where f.station_code = s.code and f.day >= today.d
    ), '[]'::jsonb),
    'forecast_issued_at', (
      select max(f.issued_at)
      from public.flow_forecasts f, today
      where f.station_code = s.code and f.day >= today.d
    )
  )
  from public.flow_stations s
  where s.code = p_code
$$;
