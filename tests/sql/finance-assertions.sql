-- Only on the synthetic database.
begin;
set local role anon;
do $$ begin
 begin perform public.fin_expenses_snapshot(); raise exception 'anon unexpectedly allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","email":"mourtadafam@gmail.com","aal":"aal2"}';
do $$ begin
 begin perform public.fin_expenses_snapshot(); raise exception 'employee unexpectedly allowed';
 exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims='{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","email":"mourtadafam@gmail.com","aal":"aal2"}';
do $$ begin
 begin perform public.fin_expenses_snapshot(); raise exception 'inactive admin unexpectedly allowed';
 exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims='{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","email":"mourtadafam@gmail.com","aal":"aal1"}';
do $$ begin
 begin perform public.fin_expenses_snapshot(); raise exception 'aal1 unexpectedly allowed';
 exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims='{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","email":"other@example.test","aal":"aal2"}';
do $$ begin
 begin perform public.fin_expenses_snapshot(); raise exception 'wrong email unexpectedly allowed';
 exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims='{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","email":"mourtadafam@gmail.com","aal":"aal2"}';
do $$
declare e constant uuid := '22222222-2222-4222-8222-222222222222';
 p constant uuid := '33333333-3333-4333-8333-333333333333';
 payload jsonb;
begin
 perform public.fin_create_expense(e,'11111111-1111-4111-8111-111111111111','transport','Test',null,'125000','2026-12-19',null);
 perform public.fin_create_expense(e,'11111111-1111-4111-8111-111111111111','transport','Test',null,'125000','2026-12-19',null);
 perform public.fin_record_settlement(p,e,'25000','2026-12-20','cash',null);
 perform public.fin_record_settlement(p,e,'25000','2026-12-20','cash',null);
 payload:=public.fin_expenses_snapshot();
 if jsonb_array_length(payload->'expenses')<>1 or jsonb_array_length(payload->'payments')<>1 or
    payload->'payments'->0->>'amountXof' is distinct from '25000'
 then raise exception 'idempotency/snapshot failed'; end if;
 begin perform public.fin_record_settlement(p,e,'26000','2026-12-20','cash',null); raise exception 'changed replay allowed';
 exception when unique_violation then null; end;
 begin perform public.fin_record_settlement('44444444-4444-4444-8444-444444444444',e,'100001','2026-12-20','cash',null); raise exception 'overpayment allowed';
 exception when invalid_parameter_value then null; end;
 begin perform public.fin_record_settlement('44444444-4444-4444-8444-444444444444',e,'1.5','2026-12-20','cash',null); raise exception 'decimal allowed';
 exception when invalid_parameter_value then null; end;
 begin perform public.fin_record_settlement('44444444-4444-4444-8444-444444444444',e,'1000','2026-12-18','cash',null); raise exception 'backdated settlement allowed';
 exception when invalid_parameter_value then null; end;
 begin perform 1 from fampro_finance_v1.expenses; raise exception 'direct read allowed';
 exception when insufficient_privilege then null; end;
 begin delete from fampro_finance_v1.expenses where id=e; raise exception 'direct delete allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin
 begin delete from public.reservations where id='11111111-1111-4111-8111-111111111111'; raise exception 'reservation deletion allowed';
 exception when foreign_key_violation then null; end;
end $$;
commit;
