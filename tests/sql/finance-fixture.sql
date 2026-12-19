-- Disposable database only. Minimal synthetic Supabase role/JWT fixture.
create role anon nologin;
create role authenticated nologin;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$
 select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
 select nullif(auth.jwt()->>'sub','')::uuid
$$;
grant usage on schema auth to anon,authenticated;
grant execute on function auth.jwt(),auth.uid() to anon,authenticated;
create table public.reservations(id uuid primary key);
create table public.staff_accounts(auth_user_id uuid primary key, role text not null, active boolean not null);
alter table public.staff_accounts enable row level security;
alter table public.reservations enable row level security;
insert into public.reservations values ('11111111-1111-4111-8111-111111111111');
insert into public.staff_accounts values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','admin',true),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','employee',true),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','admin',false);
