-- Function created OUTSIDE this directory: there is no declaration, so the type is unknown.
--
-- UNKNOWN TYPE MEANS WE REPORT. Muting something we did not check would look
-- the same as "checked, clean", and those are two different things.
-- This entry MUST appear among the deviations.

revoke all on function public.widget_elsewhere() from public, anon;
