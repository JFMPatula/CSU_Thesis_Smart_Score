alter table public.answer_keys
  add column if not exists grading_mode text not null default 'suggest';

alter table public.answer_keys drop constraint if exists answer_keys_grading_mode_check;
alter table public.answer_keys
  add constraint answer_keys_grading_mode_check check (grading_mode in ('auto', 'suggest'));

alter table public.students
  add column if not exists review_status text not null default 'finalized',
  add column if not exists finalized_at timestamptz,
  add column if not exists finalized_by uuid references auth.users(id) on delete set null;

alter table public.students drop constraint if exists students_review_status_check;
alter table public.students
  add constraint students_review_status_check check (review_status in ('pending_review', 'finalized'));

create index if not exists idx_students_review_status on public.students (review_status);

create or replace function public.student_answers_unresolved(p_answers jsonb)
returns integer
language sql
immutable
set search_path = public
as $$
  select
    coalesce((
      select count(*)::integer
      from jsonb_array_elements(case when jsonb_typeof(p_answers) = 'array' then p_answers else '[]'::jsonb end) as elem
      where coalesce((elem ->> 'needsReview')::boolean, false)
         or coalesce((elem ->> 'provisionalCredit')::boolean, false)
    ), 0)
    +
    coalesce((
      select count(*)::integer
      from jsonb_each(case when jsonb_typeof(p_answers) = 'object' then p_answers else '{}'::jsonb end) as pair
      where jsonb_typeof(pair.value) = 'object'
        and (
          coalesce((pair.value ->> 'needsReview')::boolean, false)
          or coalesce((pair.value ->> 'provisionalCredit')::boolean, false)
        )
    ), 0)
$$;

create or replace function public.student_answers_ai_touched(p_answers jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select
    exists (
      select 1
      from jsonb_array_elements(case when jsonb_typeof(p_answers) = 'array' then p_answers else '[]'::jsonb end) as elem
      where elem ->> 'gradedBy' in ('ai', 'ai-suggest', 'review')
         or elem ? 'aiVerdict'
         or elem ? 'aiConfidence'
         or coalesce((elem ->> 'provisionalCredit')::boolean, false)
    )
    or exists (
      select 1
      from jsonb_each(case when jsonb_typeof(p_answers) = 'object' then p_answers else '{}'::jsonb end) as pair
      where jsonb_typeof(pair.value) = 'object'
        and (
          pair.value ->> 'gradedBy' in ('ai', 'ai-suggest', 'review')
          or pair.value ? 'aiVerdict'
          or pair.value ? 'aiConfidence'
          or coalesce((pair.value ->> 'provisionalCredit')::boolean, false)
        )
    )
$$;

update public.students
set review_status = 'pending_review',
    finalized_at = null,
    finalized_by = null
where needs_review
   or public.student_answers_unresolved(answers) > 0
   or public.student_answers_ai_touched(answers);

create or replace function public.set_student_review_status_on_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(new.review_status, 'finalized') = 'finalized'
     and new.finalized_by is null
     and public.student_answers_ai_touched(new.answers) then
    new.review_status := 'pending_review';
    new.finalized_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists students_set_pending_on_ai_touch on public.students;
create trigger students_set_pending_on_ai_touch
before insert on public.students
for each row execute function public.set_student_review_status_on_insert();

create table if not exists public.student_review_log (
  id bigint generated always as identity primary key,
  student_id integer not null references public.students(id) on delete cascade,
  question_number integer,
  action text not null,
  actor uuid references auth.users(id) on delete set null,
  previous_value jsonb,
  new_value jsonb,
  created_at timestamptz not null default now()
);

alter table public.student_review_log enable row level security;

drop policy if exists "Owners read review log" on public.student_review_log;
create policy "Owners read review log"
  on public.student_review_log for select
  to authenticated
  using (
    public.is_admin()
    or exists (
      select 1
      from public.students s
      join public.answer_keys ak on ak.id = s.answer_key_id
      where s.id = student_review_log.student_id
        and ak.created_by = auth.uid()
    )
  );

revoke all on table public.student_review_log from public, anon;
grant select on table public.student_review_log to authenticated;

create or replace function public.sanitize_student_answers(p_answers jsonb, p_released boolean)
returns jsonb
language sql
immutable
as $$
  select case
    when p_answers is null then null
    when coalesce(p_released, false) then p_answers
    when jsonb_typeof(p_answers) = 'array' then (
      select coalesce(jsonb_agg(
        elem - 'isCorrect' - 'correctAnswer' - 'correctAnswerText'
             - 'aiExplanation' - 'aiConfidence' - 'gradedBy'
             - 'aiVerdict' - 'aiAutoAccepted' - 'aiAutoCredit'
             - 'provisionalCredit' - 'reviewedVerdict' - 'reviewedBy'
             - 'reviewedByUserId' - 'reviewedAt' - 'reviewNote'
             - 'needsReview'
      ), '[]'::jsonb)
      from jsonb_array_elements(p_answers) elem
    )
    when jsonb_typeof(p_answers) = 'object' then (
      select coalesce(jsonb_object_agg(
        key,
        case
          when jsonb_typeof(value) = 'object' then
            value - 'isCorrect' - 'correctAnswer' - 'correctAnswerText'
                  - 'aiExplanation' - 'aiConfidence' - 'gradedBy'
                  - 'aiVerdict' - 'aiAutoAccepted' - 'aiAutoCredit'
                  - 'provisionalCredit' - 'reviewedVerdict' - 'reviewedBy'
                  - 'reviewedByUserId' - 'reviewedAt' - 'reviewNote'
                  - 'needsReview'
          else value
        end
      ), '{}'::jsonb)
      from jsonb_each(p_answers)
    )
    else p_answers
  end
$$;

revoke all on function public.sanitize_student_answers(jsonb, boolean) from public, anon, authenticated;

drop function if exists public.search_student_records(integer, text, text);
create function public.search_student_records(
  p_answer_key_id integer,
  p_student_id text,
  p_fullname text
)
returns table (
  id integer,
  created_at timestamptz,
  fullname text,
  student_id text,
  score numeric,
  remarks text,
  answer_key_id integer,
  image_url text,
  answers jsonb,
  review_status text,
  feedback_released boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with scoped as (
    select
      s.id,
      s.created_at,
      s.fullname,
      s.student_id,
      s.score,
      s.remarks,
      s.answer_key_id,
      s.image_url,
      s.answers,
      s.review_status,
      (coalesce(ak.release_feedback, false) and coalesce(s.review_status, 'finalized') = 'finalized') as released
    from public.students s
    left join public.answer_keys ak on ak.id = s.answer_key_id
    where s.answer_key_id = p_answer_key_id
      and nullif(trim(p_student_id), '') is not null
      and nullif(trim(p_fullname), '') is not null
      and lower(s.student_id) = lower(trim(p_student_id))
      and lower(s.fullname) = lower(trim(p_fullname))
    order by s.created_at desc
    limit 20
  )
  select
    scoped.id,
    scoped.created_at,
    scoped.fullname,
    scoped.student_id,
    case when scoped.released then scoped.score else null end as score,
    case when scoped.released then scoped.remarks else null end as remarks,
    scoped.answer_key_id,
    scoped.image_url,
    public.sanitize_student_answers(scoped.answers, scoped.released) as answers,
    scoped.review_status,
    scoped.released as feedback_released
  from scoped
$$;

revoke all on function public.search_student_records(integer, text, text) from public;
grant execute on function public.search_student_records(integer, text, text) to anon, authenticated;

drop function if exists public.get_my_student_results();
create function public.get_my_student_results()
returns table (
  id integer,
  created_at timestamptz,
  fullname text,
  student_id text,
  score numeric,
  remarks text,
  answer_key_id integer,
  quiz_title text,
  quiz_description text,
  image_url text,
  answers jsonb,
  needs_review boolean,
  review_status text,
  feedback_released boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with scoped as (
    select
      s.id,
      s.created_at,
      s.fullname,
      s.student_id,
      s.score,
      s.remarks,
      s.answer_key_id,
      ak.title as quiz_title,
      ak.description as quiz_description,
      s.image_url,
      s.answers,
      s.needs_review,
      s.review_status,
      (coalesce(ak.release_feedback, false) and coalesce(s.review_status, 'finalized') = 'finalized') as released
    from public.students s
    left join public.answer_keys ak on ak.id = s.answer_key_id
    where s.user_id = auth.uid()
    order by s.created_at desc
  )
  select
    scoped.id,
    scoped.created_at,
    scoped.fullname,
    scoped.student_id,
    case when scoped.released then scoped.score else null end as score,
    case when scoped.released then scoped.remarks else null end as remarks,
    scoped.answer_key_id,
    scoped.quiz_title,
    scoped.quiz_description,
    scoped.image_url,
    public.sanitize_student_answers(scoped.answers, scoped.released) as answers,
    case when scoped.released then scoped.needs_review else null end as needs_review,
    scoped.review_status,
    scoped.released as feedback_released
  from scoped
$$;

revoke all on function public.get_my_student_results() from public, anon;
grant execute on function public.get_my_student_results() to authenticated;

create or replace function public.teacher_review_answer(
  p_student_id integer,
  p_question_number integer,
  p_verdict text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_verdict text := lower(trim(p_verdict));
  v_student public.students%rowtype;
  v_updated public.students%rowtype;
  v_ak public.answer_keys%rowtype;
  v_answers jsonb;
  v_previous_answer jsonb;
  v_new_answer jsonb;
  v_correct_count integer;
  v_total integer;
  v_score numeric;
  v_needs_review boolean;
  v_log_id bigint;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if v_verdict not in ('correct', 'incorrect') then
    raise exception 'Invalid review verdict';
  end if;
  if p_question_number is null or p_question_number <= 0 then
    raise exception 'Invalid question number';
  end if;

  select s.* into v_student from public.students s where s.id = p_student_id for update;
  if not found then
    raise exception 'Submission not found';
  end if;

  select ak.* into v_ak from public.answer_keys ak where ak.id = v_student.answer_key_id;
  if not found or not (
    public.is_admin()
    or (v_ak.created_by is not null and v_ak.created_by = v_uid)
  ) then
    raise exception 'Not allowed to review this submission';
  end if;

  v_answers := coalesce(v_student.answers, '[]'::jsonb);
  if jsonb_typeof(v_answers) <> 'array' then
    raise exception 'Unsupported answer format';
  end if;

  select elem into v_previous_answer
  from jsonb_array_elements(v_answers) as elem
  where (elem ->> 'questionNumber')::integer = p_question_number
  limit 1;

  if v_previous_answer is null then
    v_new_answer := jsonb_build_object(
      'questionNumber', p_question_number,
      'selectedAnswer', 'Check original image'
    );
  else
    v_new_answer := v_previous_answer;
  end if;

  v_new_answer := v_new_answer || jsonb_build_object(
    'isCorrect', v_verdict = 'correct',
    'needsReview', false,
    'provisionalCredit', false,
    'aiAutoAccepted', false,
    'reviewedVerdict', v_verdict,
    'reviewedBy', 'teacher',
    'reviewedByUserId', v_uid::text,
    'reviewedAt', now()::text,
    'reviewNote', coalesce(nullif(trim(p_note), ''), ''),
    'gradedBy', 'teacher'
  );

  if v_previous_answer is null then
    v_answers := v_answers || jsonb_build_array(v_new_answer);
  else
    select coalesce(jsonb_agg(
      case when (elem ->> 'questionNumber')::integer = p_question_number then v_new_answer else elem end
      order by ord
    ), '[]'::jsonb)
    into v_answers
    from jsonb_array_elements(v_answers) with ordinality as t(elem, ord);
  end if;

  select count(*) into v_correct_count
  from jsonb_array_elements(v_answers) as elem
  where coalesce((elem ->> 'isCorrect')::boolean, false);

  if v_ak.answer_keys is not null
     and jsonb_typeof(v_ak.answer_keys) = 'object'
     and jsonb_typeof(v_ak.answer_keys -> 'questions') = 'array' then
    v_total := greatest(jsonb_array_length(v_ak.answer_keys -> 'questions'), 1);
  else
    v_total := greatest(jsonb_array_length(v_answers), 1);
  end if;

  v_score := least(100, round(v_correct_count::numeric * 100 / v_total::numeric, 0));
  v_needs_review := public.student_answers_unresolved(v_answers) > 0;

  update public.students s
  set answers = v_answers,
      score = v_score,
      needs_review = v_needs_review,
      review_status = case when s.review_status = 'finalized' then 'pending_review' else s.review_status end,
      finalized_at = case when s.review_status = 'finalized' then null else s.finalized_at end,
      finalized_by = case when s.review_status = 'finalized' then null else s.finalized_by end
  where s.id = p_student_id
  returning * into v_updated;

  insert into public.student_review_log (
    student_id, question_number, action, actor, previous_value, new_value
  ) values (
    p_student_id,
    p_question_number,
    v_verdict,
    v_uid,
    coalesce(v_previous_answer, 'null'::jsonb),
    v_new_answer
  )
  returning id into v_log_id;

  return to_jsonb(v_updated) || jsonb_build_object('reviewLogId', v_log_id);
end;
$$;

revoke all on function public.teacher_review_answer(integer, integer, text, text) from public, anon;
grant execute on function public.teacher_review_answer(integer, integer, text, text) to authenticated;

create or replace function public.teacher_finalize_student_paper(
  p_student_id integer,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_student public.students%rowtype;
  v_updated public.students%rowtype;
  v_ak public.answer_keys%rowtype;
  v_unresolved integer;
  v_log_id bigint;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select s.* into v_student from public.students s where s.id = p_student_id for update;
  if not found then
    raise exception 'Submission not found';
  end if;

  select ak.* into v_ak from public.answer_keys ak where ak.id = v_student.answer_key_id;
  if not found or not (
    public.is_admin()
    or (v_ak.created_by is not null and v_ak.created_by = v_uid)
  ) then
    raise exception 'Not allowed to finalize this submission';
  end if;

  v_unresolved := public.student_answers_unresolved(v_student.answers);
  if v_unresolved > 0 then
    raise exception 'Resolve % pending item(s) before finalizing', v_unresolved;
  end if;

  update public.students s
  set review_status = 'finalized',
      finalized_at = now(),
      finalized_by = v_uid,
      needs_review = false
  where s.id = p_student_id
  returning * into v_updated;

  insert into public.student_review_log (
    student_id, question_number, action, actor, previous_value, new_value
  ) values (
    p_student_id,
    null,
    'finalize',
    v_uid,
    jsonb_build_object('reviewStatus', v_student.review_status),
    jsonb_build_object(
      'reviewStatus', 'finalized',
      'finalizedBy', v_uid::text,
      'note', coalesce(nullif(trim(p_note), ''), '')
    )
  )
  returning id into v_log_id;

  return to_jsonb(v_updated) || jsonb_build_object('reviewLogId', v_log_id);
end;
$$;

revoke all on function public.teacher_finalize_student_paper(integer, text) from public, anon;
grant execute on function public.teacher_finalize_student_paper(integer, text) to authenticated;

create or replace function public.teacher_reopen_student_paper(
  p_student_id integer,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_student public.students%rowtype;
  v_updated public.students%rowtype;
  v_ak public.answer_keys%rowtype;
  v_log_id bigint;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  select s.* into v_student from public.students s where s.id = p_student_id for update;
  if not found then
    raise exception 'Submission not found';
  end if;

  select ak.* into v_ak from public.answer_keys ak where ak.id = v_student.answer_key_id;
  if not found or not (
    public.is_admin()
    or (v_ak.created_by is not null and v_ak.created_by = v_uid)
  ) then
    raise exception 'Not allowed to reopen this submission';
  end if;

  update public.students s
  set review_status = 'pending_review',
      finalized_at = null,
      finalized_by = null
  where s.id = p_student_id
  returning * into v_updated;

  insert into public.student_review_log (
    student_id, question_number, action, actor, previous_value, new_value
  ) values (
    p_student_id,
    null,
    'reopen',
    v_uid,
    jsonb_build_object('reviewStatus', v_student.review_status),
    jsonb_build_object(
      'reviewStatus', 'pending_review',
      'note', coalesce(nullif(trim(p_note), ''), '')
    )
  )
  returning id into v_log_id;

  return to_jsonb(v_updated) || jsonb_build_object('reviewLogId', v_log_id);
end;
$$;

revoke all on function public.teacher_reopen_student_paper(integer, text) from public, anon;
grant execute on function public.teacher_reopen_student_paper(integer, text) to authenticated;
