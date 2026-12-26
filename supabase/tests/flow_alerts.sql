-- Prueba de los avisos de caudal. Ejecutar después de flow_alerts.sql en una base
-- de desarrollo; todo se revierte al final.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
insert into auth.sessions (id, user_id) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002');
insert into public.flow_stations (code, name, river_name, region, base_flow, active) values
  ('__alert_test_high', 'test', 'test', 'test', 1, true),
  ('__alert_test_low', 'test', 'test', 'test', 1, true),
  ('__alert_test_old', 'test', 'test', 'test', 1, true),
  ('__alert_test_sample', 'test', 'test', 'test', 1, true);
insert into public.flow_readings (station_code, ts, flow, is_sample) values
  ('__alert_test_high', now() - interval '3 hours', 20, false),
  ('__alert_test_high', now() - interval '1 hour', 31.2, false),
  ('__alert_test_low', now() - interval '1 hour', 9, false),
  ('__alert_test_old', now() - interval '7 hours', 50, false),
  ('__alert_test_sample', now() - interval '1 hour', 50, true);
delete from public.flow_alert_check;

-- Lo que puede hacer cada cuenta desde el teléfono.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-8000-000000000001", "session_id": "10000000-0000-4000-8000-000000000001", "role": "authenticated"}';
insert into public.flow_alerts (station_code, river_name, direction, flow) values
  ('__alert_test_high', 'Volcán', 'up', 30),
  ('__alert_test_low', 'Yeso', 'down', 10),
  ('__alert_test_old', 'Maipo', 'up', 30),
  ('__alert_test_sample', 'Teno', 'up', 30),
  ('test:abroad', 'Soča', 'up', 30),
  ('test:quiet', 'Sjoa', 'up', 30);

do $$
begin
  assert (select count(*) from public.flow_alerts) = 6, 'cada cuenta ve sus avisos';
  begin
    insert into public.flow_alerts (user_id, station_code, river_name, direction, flow)
      values ('00000000-0000-4000-8000-000000000002', '__alert_test_high', 'Volcán', 'up', 30);
    raise exception 'una cuenta escribió un aviso de otra';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.push_devices;
    raise exception 'los teléfonos se pueden leer desde la app';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.take_flow_alerts('[]');
    raise exception 'la app puede dar avisos por mandados';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.register_push_device('cualquier cosa', 'es', 'America/Santiago');
    raise exception 'se registró un teléfono sin token de Expo';
  exception when check_violation then null;
  end;
end $$;

set local request.jwt.claims = '{"sub": "00000000-0000-4000-8000-000000000002", "session_id": "10000000-0000-4000-8000-000000000002", "role": "authenticated"}';
do $$ begin
  assert (select count(*) from public.flow_alerts) = 0, 'una cuenta no ve los avisos de otra';
end $$;

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
do $$
begin
  begin
    perform 1 from public.flow_alerts;
    raise exception 'sin sesión responde una lista en vez de fallar';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.register_push_device('ExponentPushToken[test-1]', 'es', 'America/Santiago');
    raise exception 'sin sesión se puede registrar un teléfono';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Sin un teléfono donde avisar, el nivel no se da por avisado.
set local role service_role;
do $$ begin
  assert not exists (select 1 from public.take_flow_alerts('[]') where station_code like '\_\_alert\_test%'),
    'avisó sin teléfono';
end $$;

set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-8000-000000000001", "session_id": "10000000-0000-4000-8000-000000000001", "role": "authenticated"}';
select public.register_push_device('ExponentPushToken[test-1]', 'es', 'America/Santiago');
select public.register_push_device('ExponentPushToken[test-2]', 'en', 'Europe/Oslo');

set local role service_role;
do $$
declare
  foreign_codes text[] := public.start_flow_alert_check();
  readings jsonb := jsonb_build_array(
    jsonb_build_object('code', 'test:abroad', 'flow', 30, 'ts', now() - interval '20 minutes'),
    jsonb_build_object('code', 'test:quiet', 'flow', 29.9, 'ts', now()));
  sent text[];
begin
  assert foreign_codes @> '{test:abroad,test:quiet}', 'faltan estaciones de otros países';
  assert not foreign_codes && '{__alert_test_high}', 'una estación de Chile no se consulta afuera';
  assert public.start_flow_alert_check() is null, 'otra revisión partió antes de 10 minutos';

  select array_agg(station_code || ' ' || flow || ' ' || token || ' ' || language order by station_code, token) into sent
    from public.take_flow_alerts(readings) where station_code like '\_\_alert\_test%' or station_code like 'test:%';
  assert sent = array[
    '__alert_test_high 31.2 ExponentPushToken[test-1] es', '__alert_test_high 31.2 ExponentPushToken[test-2] en',
    '__alert_test_low 9 ExponentPushToken[test-1] es', '__alert_test_low 9 ExponentPushToken[test-2] en',
    'test:abroad 30 ExponentPushToken[test-1] es', 'test:abroad 30 ExponentPushToken[test-2] en'
  ], 'avisos: ' || sent::text;

  assert not exists (select 1 from public.take_flow_alerts(readings) where station_code = '__alert_test_high'), 'avisó dos veces';
  -- Fuera del nivel hace 23 horas: es el mismo vaivén. Hace 25: es otra vez.
  update public.flow_alerts set met_at = now() - interval '23 hours' where station_code = '__alert_test_high';
  update public.flow_alerts set met_at = now() - interval '25 hours' where station_code = '__alert_test_low';
  select array_agg(distinct station_code) into sent from public.take_flow_alerts('[]') where station_code like '\_\_alert\_test%';
  assert sent = '{__alert_test_low}', 'un día fuera del nivel: ' || sent::text;
end $$;

-- El teléfono cambia de cuenta: deja de recibir los avisos de la anterior.
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-8000-000000000002", "session_id": "10000000-0000-4000-8000-000000000002", "role": "authenticated"}';
select public.register_push_device('ExponentPushToken[test-1]', 'en', 'Europe/Oslo');
set local role service_role;
do $$ begin
  assert (select array_agg(token || ' ' || user_id || ' ' || language order by token) from public.push_devices where token like '%[test-%')
    = array['ExponentPushToken[test-1] 00000000-0000-4000-8000-000000000002 en', 'ExponentPushToken[test-2] 00000000-0000-4000-8000-000000000001 en'],
    'el teléfono sigue a nombre de la otra cuenta';
end $$;

-- Si se cierra sesión entre la consulta de niveles y el envío, no avisar.
reset role;
delete from auth.sessions where id = '10000000-0000-4000-8000-000000000001';
update public.flow_alerts set met_at = null where station_code = '__alert_test_high';
set local role service_role;
do $$ begin
  assert not exists (select 1 from public.take_flow_alerts('[]') where station_code = '__alert_test_high'),
    'avisó después de cerrar sesión';
end $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001","session_id":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$ begin
  begin
    perform public.register_push_device('ExponentPushToken[closed]', 'en', 'Europe/Oslo');
    raise exception 'se registró un teléfono con sesión cerrada';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Al borrar la cuenta no queda nada suyo.
reset role;
delete from auth.users where id = '00000000-0000-4000-8000-000000000001';
do $$ begin
  assert not exists (select 1 from public.flow_alerts where user_id = '00000000-0000-4000-8000-000000000001')
    and not exists (select 1 from public.push_devices where token = 'ExponentPushToken[test-2]'), 'quedaron avisos de una cuenta borrada';
end $$;

rollback;
