-- Avisos de caudal: marcas un río y un nivel, y el servidor te manda una
-- notificación cuando el río llega ahí, aunque la app esté cerrada.
--
-- Reaplicable. Primero probar en kayaklog-dev. Configurar las tareas con
-- scheduled_jobs.sql, después desplegar las funciones con verificación JWT.
-- Prueba: supabase/tests/flow_alerts.sql

begin;

create table if not exists public.flow_alerts (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  station_code text not null check (length(station_code) between 1 and 64),
  river_name text not null check (length(river_name) between 1 and 120),
  direction text not null check (direction in ('up', 'down')),   -- suba a / baje a
  flow numeric not null check (flow > 0 and flow < 1000000),     -- m³/s
  -- Última vez que se vio al río en ese nivel. Se avisa solo si pasó un día
  -- entero fuera de él: con el deshielo, un río cruza el mismo nivel cada tarde.
  met_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, station_code)
);

create table if not exists public.push_devices (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[[^\]]{1,200}\]$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  language text not null check (language in ('es', 'en')),
  time_zone text not null check (length(time_zone) between 1 and 64),
  ticket text,                  -- recibo del último envío, para saber si llegó
  updated_at timestamptz not null default now()
);
create index if not exists push_devices_user_idx on public.push_devices (user_id);

-- Una sola fila: cuándo partió la última revisión.
create table if not exists public.flow_alert_check (
  only_row boolean primary key default true check (only_row),
  started_at timestamptz not null
);

alter table public.flow_alerts enable row level security;
alter table public.push_devices enable row level security;
alter table public.flow_alert_check enable row level security;

-- Una dirección solo recibe avisos durante la sesión que la registró.
-- Las instalaciones anteriores vuelven a registrarse al abrir la app.
alter table public.push_devices add column if not exists session_id uuid;

drop policy if exists own_flow_alerts on public.flow_alerts;
create policy own_flow_alerts on public.flow_alerts
  as permissive for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Sin sesión debe fallar, no responder una lista vacía: el teléfono creería que
-- borraste todos tus avisos. Los teléfonos se registran con register_push_device
-- y desde la app nadie puede leerlos.
revoke all on public.flow_alerts, public.push_devices, public.flow_alert_check from public, anon, authenticated;
grant select, insert, update, delete on public.flow_alerts to authenticated;
grant select, insert, update, delete on public.flow_alerts, public.push_devices to service_role;

-- Deja este teléfono a nombre de quien tiene la sesión abierta. Si antes lo
-- usaba otra cuenta, los avisos de esa cuenta dejan de llegar aquí.
create or replace function public.register_push_device(token text, language text, time_zone text)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  current_session_id uuid := (auth.jwt()->>'session_id')::uuid;
begin
  if not exists (select 1 from auth.sessions s
    where s.id = current_session_id and s.user_id = auth.uid() and (s.not_after is null or s.not_after > now())) then
    raise exception 'Session required' using errcode = '42501';
  end if;
  if token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,200}\]$' then
    raise exception 'Invalid device token' using errcode = '23514';
  end if;

  insert into public.push_devices (token, user_id, session_id, language, time_zone)
  values (register_push_device.token, auth.uid(), current_session_id, register_push_device.language, register_push_device.time_zone)
  on conflict on constraint push_devices_pkey do update
    set user_id = excluded.user_id, session_id = excluded.session_id,
        language = excluded.language, time_zone = excluded.time_zone,
        ticket = case when push_devices.session_id = excluded.session_id then push_devices.ticket end,
        updated_at = now();
end
$$;

-- Parte una revisión y devuelve las estaciones de otros países que hay que
-- consultar. Si el cron se solapa con un reintento, no repetir la consulta.
create or replace function public.start_flow_alert_check()
returns text[]
language plpgsql volatile security definer set search_path = ''
as $$
begin
  insert into public.flow_alert_check (started_at) values (now())
  on conflict (only_row) do update set started_at = now()
    where flow_alert_check.started_at < now() - interval '10 minutes';
  if not found then return null; end if;
  -- El cierre de sesión elimina la fila de auth.sessions. No se crean triggers
  -- ni dependencias en las tablas administradas por Supabase Auth.
  delete from public.push_devices d where not exists (
    select 1 from auth.sessions s where s.id = d.session_id and s.user_id = d.user_id
      and (s.not_after is null or s.not_after > now())
  );
  return (
    select coalesce(array_agg(distinct a.station_code), '{}')
    from (
      select station_code, row_number() over (partition by user_id order by created_at) as nth
      from public.flow_alerts
      where station_code like '%:%'          -- "usgs:03451500"; las de la DGA no llevan red
        and exists (select 1 from public.push_devices d where d.user_id = flow_alerts.user_id)
    ) a
    where a.nth <= 40
  );
end
$$;

-- Los avisos que hay que mandar ahora, uno por teléfono, y los deja como dados.
-- `readings` trae la última lectura de cada estación extranjera
-- ([{"code", "flow", "ts"}]); las de Chile están en flow_readings. Una lectura de
-- más de 6 horas no cuenta, igual que en la app.
create or replace function public.take_flow_alerts(readings jsonb)
returns table (
  user_id uuid, station_code text, river_name text, direction text, level numeric,
  flow numeric, ts timestamptz, token text, language text, time_zone text
)
language sql volatile security definer set search_path = ''
as $$
  with phones as (
    select d.* from public.push_devices d
    join auth.sessions s on s.id = d.session_id and s.user_id = d.user_id
    where s.not_after is null or s.not_after > now()
  ),
  latest as (
    select r.code, r.flow, r.ts
    from jsonb_to_recordset(readings) as r(code text, flow numeric, ts timestamptz)
    union all
    select s.code, r.flow, r.ts
    from public.flow_stations s
    cross join lateral (
      select fr.flow, fr.ts, fr.is_sample from public.flow_readings fr
      where fr.station_code = s.code order by fr.ts desc limit 1
    ) r
    where s.active and not r.is_sample
  ),
  reached as (
    select a.user_id, a.station_code, l.flow, l.ts,
      a.met_at is null or a.met_at < now() - interval '24 hours' as due
    from public.flow_alerts a
    join latest l on l.code = a.station_code
    where l.ts > now() - interval '6 hours' and l.ts <= now()
      and case a.direction when 'up' then l.flow >= a.flow else l.flow <= a.flow end
      -- Sin teléfono donde avisar, el aviso queda esperando.
      and exists (select 1 from phones d where d.user_id = a.user_id)
    for update of a
  ),
  given as (
    update public.flow_alerts a set met_at = now()
    from reached r
    where a.user_id = r.user_id and a.station_code = r.station_code
    returning a.user_id, a.station_code, a.river_name, a.direction, a.flow as level, r.flow, r.ts, r.due
  )
  select g.user_id, g.station_code, g.river_name, g.direction, g.level, g.flow, g.ts, d.token, d.language, d.time_zone
  from given g
  join phones d on d.user_id = g.user_id
  where g.due
$$;

revoke execute on function public.register_push_device(text, text, text) from public, anon;
grant execute on function public.register_push_device(text, text, text) to authenticated;
revoke execute on function public.start_flow_alert_check(), public.take_flow_alerts(jsonb) from public, anon, authenticated;
grant execute on function public.start_flow_alert_check(), public.take_flow_alerts(jsonb) to service_role;

commit;
