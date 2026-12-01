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
         or coalesce((elem ->> 'missing')::boolean, false)
    ), 0)
    +
    coalesce((
      select count(*)::integer
      from jsonb_each(case when jsonb_typeof(p_answers) = 'object' then p_answers else '{}'::jsonb end) as pair
      where jsonb_typeof(pair.value) = 'object'
        and (
          coalesce((pair.value ->> 'needsReview')::boolean, false)
          or coalesce((pair.value ->> 'provisionalCredit')::boolean, false)
          or coalesce((pair.value ->> 'missing')::boolean, false)
        )
    ), 0)
$$;

drop function if exists public.student_answers_missing_rows(integer);
create function public.student_answers_missing_rows(p_student_id integer)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  with key_questions as (
    select distinct nullif(q ->> 'question_number', '')::integer as question_number
    from public.students s
    join public.answer_keys ak on ak.id = s.answer_key_id
    cross join lateral jsonb_array_elements(
      case
        when jsonb_typeof(ak.answer_keys) = 'object'
         and jsonb_typeof(ak.answer_keys -> 'questions') = 'array'
        then ak.answer_keys -> 'questions'
        else '[]'::jsonb
      end
    ) as q
    where s.id = p_student_id
  ),
  saved_rows as (
    select distinct nullif(e ->> 'questionNumber', '')::integer as question_number
    from public.students s
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(s.answers) = 'array' then s.answers else '[]'::jsonb end
    ) as e
    where s.id = p_student_id
  )
  select count(*)::integer
  from key_questions k
  where k.question_number is not null
    and not exists (
      select 1
      from saved_rows r
      where r.question_number = k.question_number
    )
$$;

revoke all on function public.student_answers_missing_rows(integer) from public, anon, authenticated;

create or replace function public.set_student_review_status_on_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.finalized_by is null then
    new.review_status := 'pending_review';
    new.finalized_at := null;
  elsif public.student_answers_ai_touched(new.answers) then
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

update public.students
set review_status = 'pending_review',
    finalized_at = null
where finalized_by is null;

create or replace function public.sanitize_student_answers(p_answers jsonb, p_released boolean)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select case
    when p_answers is null then null
    when coalesce(p_released, false) then p_answers
    when jsonb_typeof(p_answers) = 'array' then (
      select coalesce(jsonb_agg(
        elem - 'isCorrect' - 'correctAnswer' - 'correctAnswerText'
             - 'aiExplanation' - 'aiConfidence' - 'gradedBy'
             - 'aiVerdict' - 'aiAutoAccepted' - 'aiAutoCredit' - 'aiAwardedCredit'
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
                  - 'aiVerdict' - 'aiAutoAccepted' - 'aiAutoCredit' - 'aiAwardedCredit'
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
  v_unresolved integer;
  v_missing_rows integer;
  v_log_id bigint;
begin
  if v_uid is null or not public.is_teacher_or_admin() then
    raise exception 'Not allowed to review this submission';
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
    'missing', false,
    'provisionalCredit', false,
    'aiAutoAccepted', false,
    'aiAutoCredit', false,
    'aiAwardedCredit', coalesce((v_previous_answer ->> 'aiAwardedCredit')::boolean, false),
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
  v_unresolved := public.student_answers_unresolved(v_answers);

  update public.students s
  set answers = v_answers,
      score = v_score,
      needs_review = v_unresolved > 0,
      review_status = case when s.review_status = 'finalized' then 'pending_review' else s.review_status end,
      finalized_at = case when s.review_status = 'finalized' then null else s.finalized_at end,
      finalized_by = case when s.review_status = 'finalized' then null else s.finalized_by end
  where s.id = p_student_id
  returning * into v_updated;

  v_missing_rows := public.student_answers_missing_rows(p_student_id);
  if v_missing_rows > 0 then
    update public.students s
    set needs_review = true
    where s.id = p_student_id
    returning * into v_updated;
  end if;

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

create or replace function public.teacher_confirm_ai_incorrect(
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
  v_answers jsonb;
  v_updated_answers jsonb;
  v_elem jsonb;
  v_confirmed integer := 0;
  v_correct_count integer;
  v_total integer;
  v_score numeric;
  v_unresolved integer;
  v_missing_rows integer;
begin
  if v_uid is null or not public.is_teacher_or_admin() then
    raise exception 'Not allowed to review this submission';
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

  select coalesce(jsonb_agg(
    case
      when (elem ->> 'aiVerdict') = 'incorrect'
           and coalesce((elem ->> 'needsReview')::boolean, false)
           and not coalesce((elem ->> 'aiAwardedCredit')::boolean, false)
      then elem || jsonb_build_object(
        'isCorrect', false,
        'needsReview', false,
        'missing', false,
        'provisionalCredit', false,
        'aiAutoAccepted', false,
        'aiAutoCredit', false,
        'aiAwardedCredit', coalesce((elem ->> 'aiAwardedCredit')::boolean, false),
        'reviewedVerdict', 'incorrect',
        'reviewedBy', 'teacher',
        'reviewedByUserId', v_uid::text,
        'reviewedAt', now()::text,
        'reviewNote', coalesce(nullif(trim(p_note), ''), ''),
        'gradedBy', 'teacher'
      )
      else elem
    end
    order by ord
  ), '[]'::jsonb)
  into v_updated_answers
  from jsonb_array_elements(v_answers) with ordinality as t(elem, ord);

  for v_elem in
    select elem
    from jsonb_array_elements(v_answers) as elem
    where (elem ->> 'aiVerdict') = 'incorrect'
      and coalesce((elem ->> 'needsReview')::boolean, false)
      and not coalesce((elem ->> 'aiAwardedCredit')::boolean, false)
  loop
    insert into public.student_review_log (
      student_id, question_number, action, actor, previous_value, new_value
    ) values (
      p_student_id,
      (v_elem ->> 'questionNumber')::integer,
      'confirm-ai-incorrect',
      v_uid,
      v_elem,
      v_elem || jsonb_build_object('reviewedVerdict', 'incorrect', 'reviewNote', coalesce(nullif(trim(p_note), ''), ''))
    );
    v_confirmed := v_confirmed + 1;
  end loop;

  select count(*) into v_correct_count
  from jsonb_array_elements(v_updated_answers) as elem
  where coalesce((elem ->> 'isCorrect')::boolean, false);

  if v_ak.answer_keys is not null
     and jsonb_typeof(v_ak.answer_keys) = 'object'
     and jsonb_typeof(v_ak.answer_keys -> 'questions') = 'array' then
    v_total := greatest(jsonb_array_length(v_ak.answer_keys -> 'questions'), 1);
  else
    v_total := greatest(jsonb_array_length(v_updated_answers), 1);
  end if;

  v_score := least(100, round(v_correct_count::numeric * 100 / v_total::numeric, 0));
  v_unresolved := public.student_answers_unresolved(v_updated_answers);

  update public.students s
  set answers = v_updated_answers,
      score = v_score,
      needs_review = v_unresolved > 0
  where s.id = p_student_id
  returning * into v_updated;

  v_missing_rows := public.student_answers_missing_rows(p_student_id);
  if v_missing_rows > 0 then
    update public.students s
    set needs_review = true
    where s.id = p_student_id
    returning * into v_updated;
  end if;

  return to_jsonb(v_updated) || jsonb_build_object('confirmedCount', v_confirmed);
end;
$$;

revoke all on function public.teacher_confirm_ai_incorrect(integer, text) from public, anon;
grant execute on function public.teacher_confirm_ai_incorrect(integer, text) to authenticated;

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
  v_missing_flags integer;
  v_missing_rows integer;
  v_log_id bigint;
begin
  if v_uid is null or not public.is_teacher_or_admin() then
    raise exception 'Not allowed to finalize this submission';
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

  select count(*) into v_missing_flags
  from jsonb_array_elements(
    case when jsonb_typeof(v_student.answers) = 'array' then v_student.answers else '[]'::jsonb end
  ) as elem
  where coalesce((elem ->> 'missing')::boolean, false);

  if v_missing_flags > 0 then
    raise exception 'Resolve % missing answer(s) before finalizing', v_missing_flags;
  end if;

  v_missing_rows := public.student_answers_missing_rows(p_student_id);
  if v_missing_rows > 0 then
    raise exception 'Answer key has % question(s) with no saved row', v_missing_rows;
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

drop function if exists public.teacher_finalize_clean_papers(integer, text);
create function public.teacher_finalize_clean_papers(
  p_answer_key_id integer default null,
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
  v_unresolved integer;
  v_missing_flags integer;
  v_missing_rows integer;
  v_finalized_ids jsonb := '[]'::jsonb;
  v_skipped integer := 0;
begin
  if v_uid is null or not public.is_teacher_or_admin() then
    raise exception 'Not allowed to finalize submissions';
  end if;

  for v_student in
    select s.*
    from public.students s
    join public.answer_keys ak on ak.id = s.answer_key_id
    where coalesce(s.review_status, 'finalized') = 'pending_review'
      and (p_answer_key_id is null or s.answer_key_id = p_answer_key_id)
      and (public.is_admin() or ak.created_by = v_uid)
    order by s.created_at
  loop
    v_unresolved := public.student_answers_unresolved(v_student.answers);

    select count(*) into v_missing_flags
    from jsonb_array_elements(
      case when jsonb_typeof(v_student.answers) = 'array' then v_student.answers else '[]'::jsonb end
    ) as elem
    where coalesce((elem ->> 'missing')::boolean, false);

    v_missing_rows := public.student_answers_missing_rows(v_student.id);

    if v_unresolved = 0 and v_missing_flags = 0 and v_missing_rows = 0 then
      update public.students s
      set review_status = 'finalized',
          finalized_at = now(),
          finalized_by = v_uid,
          needs_review = false
      where s.id = v_student.id;

      insert into public.student_review_log (
        student_id, question_number, action, actor, previous_value, new_value
      ) values (
        v_student.id,
        null,
        'bulk-finalize',
        v_uid,
        jsonb_build_object('reviewStatus', 'pending_review'),
        jsonb_build_object(
          'reviewStatus', 'finalized',
          'finalizedBy', v_uid::text,
          'note', coalesce(nullif(trim(p_note), ''), '')
        )
      );

      v_finalized_ids := v_finalized_ids || to_jsonb(v_student.id);
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'finalizedCount', jsonb_array_length(v_finalized_ids),
    'finalizedIds', v_finalized_ids,
    'skippedCount', v_skipped
  );
end;
$$;

revoke all on function public.teacher_finalize_clean_papers(integer, text) from public, anon;
grant execute on function public.teacher_finalize_clean_papers(integer, text) to authenticated;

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
  if v_uid is null or not public.is_teacher_or_admin() then
    raise exception 'Not allowed to reopen this submission';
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
