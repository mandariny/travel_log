-- Store travel_project_url and travel_cron_secret in Vault before applying.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule('travel-booking-push','* * * * *',$job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='travel_project_url') || '/functions/v1/booking-push',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='travel_cron_secret')),
    body := '{}'::jsonb
  );
$job$);
