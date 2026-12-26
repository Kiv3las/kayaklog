-- Regresión de flow_board(). Ejecutar después de flow_board_last_reading.sql
-- en una base de desarrollo. Las estaciones de prueba se revierten al final.
begin;

insert into public.flow_stations (code, name, river_name, region, base_flow, active)
values
  ('__flow_board_test_fresh', 'test', 'test', 'test', 1, true),
  ('__flow_board_test_stale', 'test', 'test', 'test', 1, true),
  ('__flow_board_test_sample', 'test', 'test', 'test', 1, true),
  ('__flow_board_test_detail_old', 'test', 'test', 'test', 1, true),
  ('__flow_board_test_empty', 'test', 'test', 'test', 1, true),
  ('__flow_board_test_inactive', 'test', 'test', 'test', 1, false);

insert into public.flow_readings (station_code, ts, flow, is_sample)
values
  ('__flow_board_test_fresh', now() - interval '8 days', 0.5, false),
  ('__flow_board_test_fresh', now() - interval '7 days', 0.75, false),
  ('__flow_board_test_fresh', now() - interval '27 hours', 1, false),
  ('__flow_board_test_fresh', now() - interval '26 hours', 2, true),
  ('__flow_board_test_fresh', now() - interval '1 hour', 3, false),
  ('__flow_board_test_stale', now() - interval '4 days', 10, true),
  ('__flow_board_test_stale', now() - interval '3 days', 11, false),
  ('__flow_board_test_sample', now() - interval '4 days', 20, false),
  ('__flow_board_test_sample', now() - interval '2 days', 21, true),
  ('__flow_board_test_detail_old', now() - interval '10 days', 40, false),
  ('__flow_board_test_detail_old', now() - interval '9 days', 41, false),
  ('__flow_board_test_inactive', now() - interval '1 hour', 30, false);

do $$
declare
  board jsonb := public.flow_board();
  fresh jsonb;
  stale jsonb;
  sample jsonb;
  empty_station jsonb;
  detail jsonb;
begin
  select value into fresh from jsonb_array_elements(board)
    where value->>'code' = '__flow_board_test_fresh';
  select value into stale from jsonb_array_elements(board)
    where value->>'code' = '__flow_board_test_stale';
  select value into sample from jsonb_array_elements(board)
    where value->>'code' = '__flow_board_test_sample';
  select value into empty_station from jsonb_array_elements(board)
    where value->>'code' = '__flow_board_test_empty';

  if fresh->'series' is distinct from jsonb_build_array(
    jsonb_build_array(extract(epoch from now() - interval '26 hours')::bigint, 2),
    jsonb_build_array(extract(epoch from now() - interval '1 hour')::bigint, 3)
  ) then
    raise exception 'Serie reciente: orden, límite de 26 h o duplicación incorrectos: %', fresh;
  end if;
  if fresh->'is_sample' is distinct from 'false'::jsonb then
    raise exception 'is_sample debe corresponder a la última lectura reciente';
  end if;

  if stale->'series' is distinct from jsonb_build_array(
    jsonb_build_array(extract(epoch from now() - interval '3 days')::bigint, 11)
  ) or stale->'is_sample' is distinct from 'false'::jsonb then
    raise exception 'Debe conservar solo la última lectura antigua y su fecha original: %', stale;
  end if;
  if sample->'series' is distinct from jsonb_build_array(
    jsonb_build_array(extract(epoch from now() - interval '2 days')::bigint, 21)
  ) or sample->'is_sample' is distinct from 'true'::jsonb then
    raise exception 'Debe conservar is_sample de la última lectura antigua: %', sample;
  end if;

  if empty_station->'series' is distinct from '[]'::jsonb
    or empty_station->'is_sample' is distinct from 'false'::jsonb then
    raise exception 'Una estación sin mediciones debe seguir vacía: %', empty_station;
  end if;
  if exists (select from jsonb_array_elements(board)
    where value->>'code' = '__flow_board_test_inactive') then
    raise exception 'El tablero no debe incluir estaciones inactivas';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.flow_board()'::regprocedure) then
    raise exception 'flow_board debe seguir siendo security invoker para respetar RLS';
  end if;

  detail := public.flow_station_detail('__flow_board_test_fresh');
  if detail->'hourly' is distinct from jsonb_build_array(
    jsonb_build_array(extract(epoch from now() - interval '7 days')::bigint, 0.75),
    jsonb_build_array(extract(epoch from now() - interval '27 hours')::bigint, 1),
    jsonb_build_array(extract(epoch from now() - interval '26 hours')::bigint, 2),
    jsonb_build_array(extract(epoch from now() - interval '1 hour')::bigint, 3)
  ) then
    raise exception 'Detalle reciente: orden, límite de 7 días o duplicación incorrectos: %', detail;
  end if;
  detail := public.flow_station_detail('__flow_board_test_detail_old');
  if detail->'hourly' is distinct from jsonb_build_array(
    jsonb_build_array(extract(epoch from now() - interval '9 days')::bigint, 41)
  ) then
    raise exception 'El detalle debe conservar la última lectura anterior a 7 días: %', detail;
  end if;
  if jsonb_array_length(detail->'daily') <> 2 or detail->'forecast' <> '[]'::jsonb then
    raise exception 'La conservación de hourly no debe alterar daily ni forecast';
  end if;
  if public.flow_station_detail('__flow_board_test_empty')->'hourly' is distinct from '[]'::jsonb then
    raise exception 'Detalle sin mediciones debe seguir vacío';
  end if;
  if public.flow_station_detail('__flow_board_test_missing') is not null then
    raise exception 'Una estación inexistente debe devolver null';
  end if;
  if (select prosecdef from pg_proc where oid = 'public.flow_station_detail(text)'::regprocedure) then
    raise exception 'flow_station_detail debe seguir siendo security invoker para respetar RLS';
  end if;
end;
$$;

rollback;
