-- Repair in a LATER MIGRATION. This must land in the "fixed later" section
-- and must NOT affect the exit code.
grant execute on function public.gadget_touch() to service_role;
