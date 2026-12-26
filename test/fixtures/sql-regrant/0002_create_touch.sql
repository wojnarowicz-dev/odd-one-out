-- Grant BEFORE the revoke. A map that remembered only the first grant saw
-- exactly this and decided there was no later repair.
create or replace function public.gadget_touch() returns void language sql as $$ select 1 $$;
grant execute on function public.gadget_touch() to service_role;
