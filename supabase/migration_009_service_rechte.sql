-- Lucky Industries – Version 5, Nachtrag: Edge Functions (service_role) duerfen die neuen Server-Funktionen aufrufen.
-- (Das "revoke ... from public" in 007 hatte ihnen das Recht mitgenommen.)
begin;
grant execute on function public.push_targets(text, uuid[], uuid) to service_role;
grant execute on function public.chat_targets(uuid, uuid) to service_role;
grant execute on function public.report_targets(uuid) to service_role;
grant execute on function public.photo_register(uuid, text) to service_role;
grant execute on function public.photo_allowed(uuid, text[]) to service_role;
grant execute on function public.photo_trash_list() to service_role;
grant execute on function public.photo_trash_done(text[]) to service_role;
grant execute on function public.token_profile(text) to service_role;
grant execute on function public._week_stats(uuid, timestamptz, timestamptz) to service_role;
grant execute on function public.make_weekly_report(uuid, date) to service_role;
grant execute on function public.run_weekly_report(boolean, boolean) to service_role;
grant execute on function public.run_order_jobs(boolean) to service_role;
grant execute on function public.run_recurring(boolean) to service_role;
commit;
