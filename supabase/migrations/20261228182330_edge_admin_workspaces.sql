create table public.edge_admin_workspaces (
  scope text primary key check (scope in ('paper','chat','manual')),
  revision bigint not null default 0,
  records jsonb not null default '[]'::jsonb check (jsonb_typeof(records)='array' and jsonb_array_length(records)<=250),
  updated_at timestamptz not null default now()
);
alter table public.edge_admin_workspaces enable row level security;
revoke all on public.edge_admin_workspaces from public, anon, authenticated, service_role;
grant select, update (revision, records, updated_at) on public.edge_admin_workspaces to service_role;
insert into public.edge_admin_workspaces(scope) values ('paper'),('chat'),('manual');
