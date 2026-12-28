create table if not exists public.watch_rooms (
  id text primary key check (id ~ '^[a-z0-9-]{12,64}$'),
  video jsonb,
  position_seconds double precision not null default 0,
  is_playing boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.watch_rooms enable row level security;
-- No public table policies: room data is accessed through the server route only.
