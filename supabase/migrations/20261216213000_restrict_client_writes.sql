-- M8 security review: the app writes through the server (Drizzle, service connection), never through
-- PostgREST. RLS already blocks most writes, but defence in depth: take INSERT/UPDATE/DELETE away from
-- the anon and authenticated roles on every public table, then hand back only what a signed-in customer
-- may change about themselves. Row access is still limited by the RLS policies on these tables.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t.tablename);
  end loop;
end $$;

-- Profile: a customer may edit their name, email and WhatsApp opt-in, never phone, role or deleted_at.
grant update (name, email, whatsapp_opt_in) on public.users to authenticated;

-- Own addresses and cart rows (covered by the addresses_own / cart_items_own policies).
grant insert, update, delete on public.addresses to authenticated;
grant insert, update, delete on public.cart_items to authenticated;

-- Tables created by later migrations do not get client write access by default.
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;
