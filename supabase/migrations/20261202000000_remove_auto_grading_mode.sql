-- Retire the legacy 'auto' grading mode. Every answer key now uses
-- instructor-reviewed suggestions: AI credits are provisional and AI
-- "incorrect" verdicts are flagged for instructor confirmation.

alter table public.answer_keys
  alter column grading_mode set default 'suggest';

update public.answer_keys
set grading_mode = 'suggest'
where grading_mode is distinct from 'suggest';

alter table public.answer_keys drop constraint if exists answer_keys_grading_mode_check;
alter table public.answer_keys
  add constraint answer_keys_grading_mode_check check (grading_mode = 'suggest');
