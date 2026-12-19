-- CANDIDAT NON APPLIQUÉ. Hors supabase/migrations pour empêcher le déploiement automatique.
-- À tester sur projet Supabase TEST isolé ; ne pas exécuter en production.
begin;
create schema fampro_finance_v1;
revoke all on schema fampro_finance_v1 from public, anon, authenticated;
grant usage on schema fampro_finance_v1 to authenticated;
-- Vérifier explicitement que ce schéma n'est PAS dans les schémas exposés PostgREST.

create table fampro_finance_v1.expenses (
  id uuid primary key,
  reservation_id uuid references public.reservations(id) on delete restrict,
  category text not null check (category in ('transport','personnel','location','achats','maintenance','communication','charges_fixes','autre')),
  label text not null check (char_length(label) between 1 and 160 and label=btrim(label)),
  supplier text check (char_length(supplier) between 1 and 160 and supplier=btrim(supplier)),
  amount_xof bigint not null check (amount_xof between 1 and 999999999999999),
  expense_date date not null check (isfinite(expense_date)),
  evidence_ref text check (char_length(evidence_ref) between 1 and 200 and evidence_ref=btrim(evidence_ref)),
  actor uuid not null,
  created_at timestamptz not null default now()
);
create index expenses_reservation on fampro_finance_v1.expenses(reservation_id);
create index expenses_date on fampro_finance_v1.expenses(expense_date);
create table fampro_finance_v1.settlements (
  id uuid primary key,
  expense_id uuid not null references fampro_finance_v1.expenses(id) on delete restrict,
  amount_xof bigint not null check (amount_xof between 1 and 999999999999999),
  payment_date date not null check (isfinite(payment_date)),
  method text not null check (method in ('cash','wave','orange_money','bank','cheque','other')),
  reference text check (char_length(reference) between 1 and 200 and reference=btrim(reference)),
  actor uuid not null,
  created_at timestamptz not null default now()
);
create index settlements_expense on fampro_finance_v1.settlements(expense_id);
create index settlements_date on fampro_finance_v1.settlements(payment_date);
alter table fampro_finance_v1.expenses enable row level security;
alter table fampro_finance_v1.settlements enable row level security;
revoke all on all tables in schema fampro_finance_v1 from public, anon, authenticated;
-- Tables privées, aucune politique d'accès direct, aucune suppression ou modification RPC.
-- Les fonctions à privilèges élevés ci-dessous sont dans le schéma non exposé et vérifient les droits à chaque appel.

create function fampro_finance_v1.assert_owner() returns uuid
language plpgsql security invoker set search_path='' as $$
declare who uuid := auth.uid();
begin
  if who is null or auth.jwt()->>'aal' is distinct from 'aal2'
    or lower(auth.jwt()->>'email') is distinct from 'mourtadafam@gmail.com'
    or not exists(select 1 from public.staff_accounts s where s.auth_user_id=who and s.active is true and s.role='admin')
  then raise exception 'Accès financier administrateur MFA requis' using errcode='42501'; end if;
  return who;
end $$;
create function fampro_finance_v1.parse_xof(v text) returns bigint
language plpgsql immutable security invoker set search_path='' as $$
begin
  if v is null or v !~ '^[1-9][0-9]{0,14}$' then raise exception 'Montant XOF entier positif requis' using errcode='22023'; end if;
  return v::bigint;
end $$;

create function fampro_finance_v1.create_expense(p_id uuid,p_reservation uuid,p_category text,p_label text,p_supplier text,
  p_amount text,p_date date,p_evidence_ref text) returns uuid
language plpgsql security definer set search_path='' as $$
declare who uuid := fampro_finance_v1.assert_owner(); a bigint := fampro_finance_v1.parse_xof(p_amount);
  existing fampro_finance_v1.expenses;
begin
  insert into fampro_finance_v1.expenses(id,reservation_id,category,label,supplier,amount_xof,expense_date,evidence_ref,actor)
  values(p_id,p_reservation,p_category,p_label,p_supplier,a,p_date,p_evidence_ref,who)
  on conflict(id) do nothing;
  select * into strict existing from fampro_finance_v1.expenses where id=p_id;
  if row(existing.reservation_id,existing.category,existing.label,existing.supplier,existing.amount_xof,existing.expense_date,existing.evidence_ref,existing.actor)
     is distinct from row(p_reservation,p_category,p_label,p_supplier,a,p_date,p_evidence_ref,who)
  then raise exception 'Identifiant de dépense déjà utilisé' using errcode='23505'; end if;
  return p_id;
end $$;

create function fampro_finance_v1.record_settlement(p_id uuid,p_expense uuid,p_amount text,p_date date,p_method text,p_reference text)
returns uuid language plpgsql security definer set search_path='' as $$
declare who uuid := fampro_finance_v1.assert_owner(); a bigint := fampro_finance_v1.parse_xof(p_amount);
  e fampro_finance_v1.expenses; existing fampro_finance_v1.settlements; paid numeric;
begin
  -- Verrou commun à tous les règlements de la même dépense.
  select * into strict e from fampro_finance_v1.expenses where id=p_expense for update;
  select * into existing from fampro_finance_v1.settlements where id=p_id;
  if found then
    if row(existing.expense_id,existing.amount_xof,existing.payment_date,existing.method,existing.reference,existing.actor)
      is distinct from row(p_expense,a,p_date,p_method,p_reference,who)
    then raise exception 'Identifiant de règlement déjà utilisé' using errcode='23505'; end if;
    return p_id;
  end if;
  if p_date is null or p_date<e.expense_date then raise exception 'Date de règlement invalide' using errcode='22023'; end if;
  select coalesce(sum(amount_xof),0) into paid from fampro_finance_v1.settlements where expense_id=p_expense;
  if paid+a>e.amount_xof then raise exception 'Montant supérieur au reste dû' using errcode='22023'; end if;
  -- Un conflit entre deux dépenses différentes échoue sur la PK ; aucune écriture partielle.
  insert into fampro_finance_v1.settlements(id,expense_id,amount_xof,payment_date,method,reference,actor)
  values(p_id,p_expense,a,p_date,p_method,p_reference,who);
  return p_id;
end $$;

create function fampro_finance_v1.snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare who uuid := fampro_finance_v1.assert_owner(); payload jsonb;
begin
 with e as (select * from fampro_finance_v1.expenses order by id limit 1001),
 p as (select * from fampro_finance_v1.settlements order by id limit 1001)
 select jsonb_build_object('complete',(select count(*)<=1000 from e) and (select count(*)<=1000 from p),
 'expenses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'eventId',reservation_id,'category',category,'label',label,'supplier',supplier,
 'amountXof',amount_xof::text,'date',expense_date,'evidenceRef',evidence_ref) order by id) from e),'[]'::jsonb),
 'payments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'expenseId',expense_id,'amountXof',amount_xof::text,
 'date',payment_date,'method',method,'reference',reference) order by id) from p),'[]'::jsonb))
 into payload;
 if payload->>'complete' is distinct from 'true' then raise exception 'Journal trop volumineux : agrégation serveur nécessaire'; end if;
 return payload;
end $$;
revoke all on all functions in schema fampro_finance_v1 from public,anon,authenticated;
grant execute on function fampro_finance_v1.create_expense(uuid,uuid,text,text,text,text,date,text),
 fampro_finance_v1.record_settlement(uuid,uuid,text,date,text,text),fampro_finance_v1.snapshot() to authenticated;

-- Façades API invoker : aucun privilège supplémentaire, délégation aux routines privées gardées.
create function public.fin_create_expense(p_id uuid,p_reservation uuid,p_category text,p_label text,p_supplier text,
 p_amount text,p_date date,p_evidence_ref text) returns uuid
language sql security invoker set search_path='' as $$
 select fampro_finance_v1.create_expense(p_id,p_reservation,p_category,p_label,p_supplier,p_amount,p_date,p_evidence_ref)
$$;
create function public.fin_record_settlement(p_id uuid,p_expense uuid,p_amount text,p_date date,p_method text,p_reference text)
returns uuid language sql security invoker set search_path='' as $$
 select fampro_finance_v1.record_settlement(p_id,p_expense,p_amount,p_date,p_method,p_reference)
$$;
create function public.fin_expenses_snapshot() returns jsonb language sql security invoker set search_path='' as $$
 select fampro_finance_v1.snapshot()
$$;
revoke all on function public.fin_create_expense(uuid,uuid,text,text,text,text,date,text),
 public.fin_record_settlement(uuid,uuid,text,date,text,text),public.fin_expenses_snapshot() from public,anon,authenticated;
grant execute on function public.fin_create_expense(uuid,uuid,text,text,text,text,date,text),
 public.fin_record_settlement(uuid,uuid,text,date,text,text),public.fin_expenses_snapshot() to authenticated;
commit;
