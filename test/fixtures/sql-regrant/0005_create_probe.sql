-- Grant before the revoke, and NOTHING later. Contrast with gadget_touch:
-- an earlier grant is NOT a repair.
create or replace function public.gadget_probe() returns void language sql as $$ select 1 $$;
grant execute on function public.gadget_probe() to service_role;
