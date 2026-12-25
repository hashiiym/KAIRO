-- KAIRO × Sarvam AI Phase 3 Migration (Review before applying to production)
-- Adds Phase 3 STT budget cap (150 credits; cumulative 400 / 1,000 while protecting 400 reserve)
-- and audio_seconds tracking inside finalize_sarvam_credits.

alter table public.sarvam_budget_state
  add column if not exists phase_3_limit numeric(12,4) not null default 150;

update public.sarvam_budget_state
set phase_limit = greatest(phase_limit, 400),
    updated_at = now()
where id = 'global';

create or replace function public.finalize_sarvam_credits(
  p_request_id text,
  p_status text,
  p_input_tokens integer default 0,
  p_output_tokens integer default 0,
  p_confirmed_credits numeric default null,
  p_confirmed_inr numeric default null,
  p_error_code text default null,
  p_document_pages integer default 0,
  p_audio_seconds numeric default 0
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.sarvam_usage_ledger%rowtype;
  v_delta numeric;
begin
  select * into v_row from public.sarvam_usage_ledger where request_id = p_request_id for update;
  if not found or v_row.mode = 'mock' then
    return;
  end if;

  if p_status = 'failed' and v_row.status = 'reserved' then
    update public.sarvam_budget_state
    set development_spent = greatest(0, development_spent - v_row.estimated_credits),
        updated_at = now()
    where id = 'global';

    update public.sarvam_usage_ledger
    set status = 'failed',
        confirmed_credits = 0,
        confirmed_inr = 0,
        error_code = p_error_code,
        updated_at = now()
    where request_id = p_request_id;
    return;
  end if;

  v_delta := coalesce(p_confirmed_credits, v_row.estimated_credits) - v_row.estimated_credits;

  update public.sarvam_budget_state
  set development_spent = greatest(0, development_spent + v_delta),
      updated_at = now()
  where id = 'global';

  update public.sarvam_usage_ledger
  set status = p_status,
      input_tokens = coalesce(p_input_tokens, 0),
      output_tokens = coalesce(p_output_tokens, 0),
      document_pages = greatest(coalesce(p_document_pages, 0), document_pages),
      audio_seconds = greatest(coalesce(p_audio_seconds, 0), audio_seconds),
      confirmed_credits = coalesce(p_confirmed_credits, v_row.estimated_credits),
      confirmed_inr = coalesce(p_confirmed_inr, v_row.estimated_inr),
      error_code = p_error_code,
      updated_at = now()
  where request_id = p_request_id;
end;
$$;
