-- An ordinary function that needs EXECUTE. Revoked, not granted, and not
-- repaired later — this is a deviation and must remain one.
--
-- This is the threshold of the whole change: excluding trigger functions must
-- not take away a single finding of this shape.

create or replace function public.widget_delta(id uuid, note text) returns void language sql as $$ select 1 $$;
revoke all on function public.widget_delta(uuid, text) from public, anon, authenticated;
