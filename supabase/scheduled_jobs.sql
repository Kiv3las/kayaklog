-- Antes de desplegar los tres trabajos, preparar Vault en cada proyecto:
-- kayaklog_url (https://<ref>.supabase.co), kayaklog_anon (JWT público),
-- kayaklog_cron (32 bytes aleatorios en hexadecimal, distintos en cada entorno).
-- Guardar el mismo valor de kayaklog_cron como KAYAKLOG_CRON_SECRET en Edge
-- Secrets. Mantener verify_jwt habilitado. La app nunca recibe esa clave.
begin;
create schema if not exists kayaklog_jobs;
revoke all on schema kayaklog_jobs from public, anon, authenticated;
create or replace function kayaklog_jobs.invoke(job text)
returns bigint language plpgsql security invoker set search_path = ''
as $$
declare
  origin text;
  api_key text;
  cron_secret text;
begin
  if job is null or job not in ('collect-flows', 'collect-forecasts', 'flow-alerts') then
    raise exception 'Invalid job';
  end if;
  select decrypted_secret into strict origin from vault.decrypted_secrets where name = 'kayaklog_url';
  select decrypted_secret into strict api_key from vault.decrypted_secrets where name = 'kayaklog_anon';
  select decrypted_secret into strict cron_secret from vault.decrypted_secrets where name = 'kayaklog_cron';
  if origin !~ '^https://[a-z0-9]{20}\.supabase\.co$' or cron_secret !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid scheduler settings';
  end if;
  return net.http_post(
    url := origin || '/functions/v1/' || job,
    headers := jsonb_build_object('Authorization', 'Bearer ' || api_key, 'Content-Type', 'application/json',
                                  'x-kayaklog-cron', cron_secret),
    body := '{}'::jsonb, timeout_milliseconds := 150000);
end $$;
revoke all on function kayaklog_jobs.invoke(text) from public, anon, authenticated;
do $$
begin
  if (select count(*) from vault.secrets where name in ('kayaklog_url','kayaklog_anon','kayaklog_cron')) <> 3 then
    raise exception 'Configure Vault before scheduling';
  end if;
end $$;

select cron.schedule('collect-flows-hourly', '5 * * * *', $$select kayaklog_jobs.invoke('collect-flows')$$);
select cron.schedule('collect-forecasts', '20 9,21 * * *', $$select kayaklog_jobs.invoke('collect-forecasts')$$);
select cron.schedule('flow-alerts-hourly', '15 * * * *', $$select kayaklog_jobs.invoke('flow-alerts')$$);
commit;
