-- Two functions for which EXECUTE is not needed at all.
-- Revoking without granting is the intended end state here, not half a pair:
-- PostgreSQL checks EXECUTE at CREATE TRIGGER, not when the trigger fires,
-- and a direct call fails with 0A000 "trigger functions can only be called as triggers".
--
-- NEITHER of these two may land among the deviations.

create or replace function public.widget_stamp() returns trigger language plpgsql as $$
begin
  new.touched_at = now();
  return new;
end
$$;
revoke execute on function public.widget_stamp() from public;

create or replace function public.widget_watch() returns event_trigger language plpgsql as $$
begin
  perform 1;
end
$$;
revoke execute on function public.widget_watch() from public;
