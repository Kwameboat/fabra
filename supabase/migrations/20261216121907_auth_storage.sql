-- 1) Create a public.users profile row whenever Supabase Auth creates a user (phone OTP sign-up).
--    auth.users.phone is stored without "+", we store E.164 with "+".
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.users (id, phone)
  values (new.id, '+' || ltrim(coalesce(new.phone, ''), '+'))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- 2) Customer-facing order numbers start at 100001 (shown as FB-100001).
alter sequence public.orders_number_seq restart with 100001;

-- 3) Private storage buckets. Files are served only through short-lived signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('search-images', 'search-images', false, 2097152, array['image/jpeg', 'image/png', 'image/webp']),
  ('qc-photos', 'qc-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('lead-photos', 'lead-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('receipts', 'receipts', false, 2097152, array['application/pdf'])
on conflict (id) do nothing;
