#!/usr/bin/env bash
set -euo pipefail
# Fail closed: only a fixture DB on loopback (the GitHub service).
[[ "${PGHOST:-}" == "127.0.0.1" && "${PGDATABASE:-}" == "finance_fixture" ]] || { echo "Refus : base fixture requise"; exit 1; }
psql -X -v ON_ERROR_STOP=1 -f tests/sql/finance-fixture.sql
psql -X -v ON_ERROR_STOP=1 -f docs/finance-preproduction/FIN-02B_expenses_candidate.sql
psql -X -v ON_ERROR_STOP=1 -f tests/sql/finance-assertions.sql
claims='{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","email":"mourtadafam@gmail.com","aal":"aal2"}'
# Two concurrent attempts of 100000 against a 100000 remaining balance.
# One must commit, the other must fail. The final balance must be exact.
attempt() {
  psql -X -v ON_ERROR_STOP=1 -c "begin; set local role authenticated; set local request.jwt.claims='$claims'; select public.fin_record_settlement('$1','22222222-2222-4222-8222-222222222222','100000','2026-12-21','wave',null); select pg_sleep(1); commit;"
}
set +e
attempt '55555555-5555-4555-8555-555555555555' > /tmp/finance-attempt-1.log 2>&1 & a=$!
attempt '66666666-6666-4666-8666-666666666666' > /tmp/finance-attempt-2.log 2>&1 & b=$!
wait "$a"; ra=$?
wait "$b"; rb=$?
set -e
if [[ "$ra" == 0 && "$rb" != 0 ]]; then grep -q 'Montant supérieur au reste dû' /tmp/finance-attempt-2.log
elif [[ "$rb" == 0 && "$ra" != 0 ]]; then grep -q 'Montant supérieur au reste dû' /tmp/finance-attempt-1.log
else cat /tmp/finance-attempt-{1,2}.log; exit 1; fi
actual=$(psql -X -At -v ON_ERROR_STOP=1 -c "select count(*)||':'||sum(amount_xof) from fampro_finance_v1.settlements where expense_id='22222222-2222-4222-8222-222222222222'")
[[ "$actual" == '2:125000' ]]
echo "Recette PostgreSQL synthétique réussie (permissions, idempotence, concurrence)."
