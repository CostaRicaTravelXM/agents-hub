-- Excel downloads from a report email (Admin → Reports).
-- Each email carries two buttons that download its lists as Excel files. The people who
-- receive a report often have no Hub account, so the link itself is the key: a long
-- random token made for that one send. Only its SHA-256 hash is kept here, so reading
-- this table never gives anyone a working link. Additive only.

alter table public.hub_report_runs add column download_token_hash text;
create unique index hub_report_runs_download_idx on public.hub_report_runs (download_token_hash)
  where download_token_hash is not null;
