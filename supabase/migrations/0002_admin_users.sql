-- The admin's list of accounts with their email (emails live in auth.users, which the API cannot read).
create or replace function public.admin_users()
returns table (id uuid, email text, full_name text, avatar_url text, role text, created_at timestamptz, last_sign_in_at timestamptz, confirmed boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only an admin can see the accounts.';
  end if;
  return query
    select p.id, u.email::text, p.full_name, p.avatar_url, p.role, p.created_at, u.last_sign_in_at, u.email_confirmed_at is not null
    from public.profiles p
    join auth.users u on u.id = p.id
    order by p.created_at desc;
end;
$$;

revoke all on function public.admin_users() from public, anon;
grant execute on function public.admin_users() to authenticated;
