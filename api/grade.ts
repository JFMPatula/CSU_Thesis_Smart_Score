import { createHash, randomBytes } from 'node:crypto'
import {
  GRADING_SYSTEM_PROMPT,
  buildGradingPrompt,
} from './_lib/gradingPrompt.js'
import {
  applyDurableRateLimit,
  getAdminClient,
  getTokenFromRequest,
  isPendingUser,
  parseBody,
  roleTitleOf,
} from './_lib/http.js'

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
const GROQ_MODEL = (process.env.GROQ_GRADING_MODEL || 'openai/gpt-oss-120b').trim()
const MAX_ANSWER_CHARS = 500
const MAX_ANSWERS = 200
const MAX_NOTE_CHARS = 500

type AiVerdict = 'correct' | 'incorrect' | 'review'
type GradingMode = 'auto' | 'suggest'
type GradedBy = 'choice' | 'exact' | 'ai' | 'ai-suggest' | 'review'

interface AiResult {
  verdict: AiVerdict
  explanation: string
}

interface KeyQuestion {
  questionNumber: number
  questionText: string
  correctAnswer: string
  acceptedAnswers: string[]
  gradingNote: string
}

interface SubmittedAnswer {
  questionNumber: number
  selectedAnswer: string
  confidence?: number
  alternatives?: string[]
}

interface DraftRow extends KeyQuestion {
  selectedAnswer: string
  confidence?: number
  alternatives?: string[]
  missing: boolean
  exact: boolean
}

function normalize(value: unknown): string {
  return String(value ?? '').trim().slice(0, MAX_ANSWER_CHARS)
}

function normalizeStudentId(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().slice(0, 64)
}

function normalizeFullname(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, 100)
}

function generateClaimCode(): string {
  return randomBytes(4).toString('hex').toUpperCase()
}

function hashClaimCode(code: string): string {
  return createHash('sha256').update(code.trim().toUpperCase()).digest('hex')
}

function isChoice(value: string): boolean {
  return /^[A-Da-d]$/.test(value)
}

function equalsIgnoringCase(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function isExactAccepted(answer: string, question: KeyQuestion): boolean {
  if (equalsIgnoringCase(answer, question.correctAnswer)) return true
  return question.acceptedAnswers.some((accepted) => equalsIgnoringCase(answer, accepted))
}

function normalizeAcceptedAnswers(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .slice(0, 20)
      .map((item) => normalize(item))
      .filter((item) => item.length > 0)
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .slice(0, 20)
      .map((item) => normalize(item))
      .filter((item) => item.length > 0)
  }
  return []
}

function gradingModeOf(value: unknown): GradingMode {
  return value === 'auto' ? 'auto' : 'suggest'
}

function deduplicateAnswers(answers: any[]): any[] {
  const seen = new Set<number>()
  return answers.filter((answer) => {
    const qn = Number(answer?.questionNumber)
    if (!Number.isInteger(qn) || qn <= 0 || seen.has(qn)) return false
    seen.add(qn)
    return true
  })
}

function buildKeyQuestions(value: any): KeyQuestion[] {
  if (!value || !Array.isArray(value.questions)) return []

  const questions: KeyQuestion[] = []
  const seen = new Set<number>()

  for (const item of value.questions) {
    const questionNumber = Number(item?.question_number ?? item?.questionNumber)
    if (!Number.isInteger(questionNumber) || questionNumber <= 0 || seen.has(questionNumber)) continue
    seen.add(questionNumber)
    questions.push({
      questionNumber,
      questionText: normalize(item?.question_text ?? item?.questionText).slice(0, MAX_NOTE_CHARS),
      correctAnswer: normalize(item?.correct_answer ?? item?.correctAnswer),
      acceptedAnswers: normalizeAcceptedAnswers(item?.accepted_answers ?? item?.acceptedAnswers),
      gradingNote: normalize(item?.grading_note ?? item?.gradingNote).slice(0, MAX_NOTE_CHARS),
    })
  }

  return questions.slice(0, MAX_ANSWERS)
}

async function evaluateStudentAnswers(pairs: Array<KeyQuestion & SubmittedAnswer>): Promise<Map<number, AiResult>> {
  const results = new Map<number, AiResult>()
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey || pairs.length === 0) return results

  const entries = pairs.map((pair, index) => ({
    id: index + 1,
    questionNumber: pair.questionNumber,
    questionText: pair.questionText,
    studentAnswer: pair.selectedAnswer,
    correctAnswer: pair.correctAnswer,
    acceptedAnswers: pair.acceptedAnswers,
    gradingNote: pair.gradingNote,
  }))

  try {
    const resp = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + apiKey,
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [
          { role: 'system', content: GRADING_SYSTEM_PROMPT },
          { role: 'user', content: buildGradingPrompt(entries) },
        ],
        temperature: 0,
        max_completion_tokens: 2048,
        response_format: { type: 'json_object' },
      }),
    })

    const json = await resp.json().catch(() => null)
    if (!resp.ok) {
      console.error(
        'Groq grading request failed:',
        resp.status,
        String(json?.error?.message || '').slice(0, 300)
      )
      return results
    }

    const content = json?.choices?.[0]?.message?.content || ''
    const match = content.match(/\{[\s\S]*\}/)
    if (!match) {
      console.error('Groq grading response contained no JSON:', content.length)
      return results
    }

    const parsed = JSON.parse(match[0])
    if (!Array.isArray(parsed.results)) {
      console.error('Groq grading response contained no results array')
      return results
    }

    parsed.results.forEach((r: any) => {
      const id = Number(r?.id)
      if (!Number.isFinite(id)) return
      const pair = pairs[id - 1]
      if (!pair) return
      const verdict: AiVerdict =
        r.verdict === 'correct' || r.verdict === 'incorrect' || r.verdict === 'review'
          ? r.verdict
          : 'review'
      results.set(pair.questionNumber, {
        verdict,
        explanation:
          typeof r.explanation === 'string' ? r.explanation.trim().slice(0, 300) : '',
      })
    })
  } catch (err) {
    console.error('Student answer evaluation failed:', err)
  }

  return results
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const body = parseBody(req)
  const quizId = Number(body.quizId ?? body.answerKeyId)
  if (!Number.isInteger(quizId) || quizId <= 0) {
    res.status(400).json({ error: 'A valid quiz ID is required' })
    return
  }

  if (!(await applyDurableRateLimit(req, res, 100, 60 * 60 * 1000, `grade:${quizId}`))) return
  if (!(await applyDurableRateLimit(req, res, 30, 60_000, 'grade'))) return

  const admin = getAdminClient()
  if (!admin) {
    res.status(500).json({ error: 'Server is not configured' })
    return
  }

  let userId: string | null = null
  const token = getTokenFromRequest(req)
  if (token) {
    const { data, error } = await admin.auth.getUser(token)
    if (!error && data?.user && !isPendingUser(data.user)) {
      const roleTitle = await roleTitleOf(admin, data.user)
      if (roleTitle === 'student') userId = data.user.id
    }
  }

  const student = body.student && typeof body.student === 'object' ? body.student : {}
  const studentId = normalizeStudentId(
    body.studentId ?? body.student_id ?? student.student_id ?? student.studentId
  )
  const fullname = normalizeFullname(
    body.fullname ?? body.fullName ?? student.fullname ?? student.fullName
  )
  const answers = body.answers
  const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : null
  if (!studentId || studentId.length > 64) {
    res.status(400).json({ error: 'Student ID must be between 1 and 64 characters' })
    return
  }
  if (!fullname || fullname.length < 2 || fullname.length > 100) {
    res.status(400).json({ error: 'Full name must be between 2 and 100 characters' })
    return
  }
  if (!Array.isArray(answers)) {
    res.status(400).json({ error: 'Answers must be an array' })
    return
  }
  if (answers.length > MAX_ANSWERS) {
    res.status(400).json({ error: `Too many answers (maximum ${MAX_ANSWERS})` })
    return
  }

  if (imageUrl) {
    if (imageUrl.length > 1024) {
      res.status(400).json({ error: 'Invalid image URL' })
      return
    }
    const allowedPrefixes = ['/api/signed-url?bucket=student-answers', 'student-answers/']
    const isAllowed = allowedPrefixes.some((prefix) => imageUrl.startsWith(prefix))
    if (!isAllowed) {
      res.status(400).json({ error: 'Invalid image URL - only student-answers storage paths are allowed' })
      return
    }
  }

  const submitted: SubmittedAnswer[] = []

  for (const answer of deduplicateAnswers(answers)) {
    const questionNumber = Number(answer?.questionNumber)
    if (!Number.isInteger(questionNumber) || questionNumber <= 0) continue
    if (
      answer?.selectedAnswer !== undefined &&
      answer?.selectedAnswer !== null &&
      typeof answer.selectedAnswer !== 'string'
    ) {
      res.status(400).json({ error: 'Each answer must be text' })
      return
    }
    submitted.push({
      questionNumber,
      selectedAnswer: normalize(answer?.selectedAnswer),
      confidence: typeof answer?.confidence === 'number' ? answer.confidence : undefined,
      alternatives: Array.isArray(answer?.alternatives)
        ? answer.alternatives.slice(0, 10).map((item: unknown) => String(item).slice(0, MAX_ANSWER_CHARS))
        : undefined,
    })
  }

  const { data: answerKey, error: akError } = await admin
    .from('answer_keys')
    .select('id, title, answer_keys, answer_images, created_by, is_active, access_code, release_feedback, grading_mode')
    .eq('id', quizId)
    .single()

  if (akError || !answerKey) {
    res.status(404).json({ error: 'Answer key not found' })
    return
  }
  if (!answerKey.is_active) {
    res.status(403).json({ error: 'This quiz is not currently accepting submissions' })
    return
  }

  const requiredAccessCode =
    typeof answerKey.access_code === 'string' ? answerKey.access_code.trim() : ''
  if (requiredAccessCode) {
    const providedAccessCode = typeof body.accessCode === 'string' ? body.accessCode.trim() : ''
    if (
      !providedAccessCode ||
      providedAccessCode.toLowerCase() !== requiredAccessCode.toLowerCase()
    ) {
      res.status(403).json({ error: 'A valid access code is required for this quiz.' })
      return
    }
  }

  const keyQuestions = buildKeyQuestions(answerKey.answer_keys)
  if (keyQuestions.length === 0) {
    res.status(400).json({ error: 'Answer key has no questions' })
    return
  }

  const gradingMode = gradingModeOf(answerKey.grading_mode)
  const submittedByQuestion = new Map(submitted.map((answer) => [answer.questionNumber, answer]))

  const draftRows: DraftRow[] = keyQuestions.map((question) => {
    const submittedAnswer = submittedByQuestion.get(question.questionNumber)
    const selectedAnswer = submittedAnswer?.selectedAnswer || ''
    const missing = !submittedAnswer || selectedAnswer.trim().length === 0
    const choice = isChoice(selectedAnswer) && isChoice(question.correctAnswer)
    const exact =
      !missing &&
      (choice
        ? selectedAnswer.toUpperCase() === question.correctAnswer.toUpperCase()
        : isExactAccepted(selectedAnswer, question))

    return {
      ...question,
      selectedAnswer,
      confidence: submittedAnswer?.confidence,
      alternatives: submittedAnswer?.alternatives,
      missing,
      exact,
    }
  })

  const aiPairs = draftRows
    .filter((row) => !row.missing && !row.exact && row.correctAnswer.trim().length > 0)
    .map((row) => ({ ...row }))

  const aiResults = await evaluateStudentAnswers(aiPairs)

  const comparisons: any[] = []
  const answersWithVerdict: any[] = []
  let totalCorrect = 0

  for (const row of draftRows) {
    let isCorrect = false
    let needsReview = false
    let provisionalCredit = false
    let aiAutoAccepted = false
    let aiAutoCredit = false
    let aiAwardedCredit = false
    let gradedBy: GradedBy = 'review'
    let explanation = ''
    let aiVerdict: AiVerdict | undefined

    if (row.missing) {
      explanation = 'No response found - check original image.'
    } else if (row.exact) {
      isCorrect = true
      gradedBy = isChoice(row.selectedAnswer) && isChoice(row.correctAnswer) ? 'choice' : 'exact'
      explanation = 'Exact match with the answer key.'
    } else {
      const ai = aiResults.get(row.questionNumber)
      explanation = ai?.explanation || ''
      aiVerdict = ai?.verdict
      aiAwardedCredit = ai?.verdict === 'correct'
      const decided = !!ai && ai.verdict !== 'review'

      if (gradingMode === 'auto' && decided) {
        isCorrect = ai!.verdict === 'correct'
        needsReview = false
        aiAutoAccepted = true
        aiAutoCredit = isCorrect
        gradedBy = 'ai'
        explanation = explanation || 'AI graded this answer under instructor rules.'
      } else if (gradingMode === 'suggest' && decided && ai!.verdict === 'incorrect') {
        needsReview = false
        gradedBy = 'ai-suggest'
        explanation = explanation || 'AI marked this answer incorrect.'
      } else {
        needsReview = true
        isCorrect = ai?.verdict === 'correct'
        provisionalCredit = isCorrect
        gradedBy = ai?.verdict === 'correct' ? 'ai-suggest' : 'review'
        if (ai?.verdict === 'correct') {
          explanation = explanation || 'AI suggestion - awaiting instructor confirmation.'
        } else {
          explanation = explanation || 'Uncertain match - flagged for teacher review.'
        }
      }
    }

    if (isCorrect) totalCorrect += 1

    const saved = {
      questionNumber: row.questionNumber,
      selectedAnswer: row.missing ? 'Check original image' : row.selectedAnswer,
      alternatives: row.alternatives,
      correctAnswer: row.correctAnswer,
      isCorrect,
      needsReview,
      missing: row.missing,
      aiExplanation: explanation,
      gradedBy,
      aiVerdict,
      aiAutoAccepted,
      aiAutoCredit,
      aiAwardedCredit,
      provisionalCredit,
    }

    comparisons.push({
      questionNumber: row.questionNumber,
      studentAnswer: row.selectedAnswer,
      correctAnswer: row.correctAnswer,
      isCorrect,
      points: isCorrect ? 1 : 0,
      needsReview,
      missing: row.missing,
      explanation,
      gradedBy,
      aiVerdict,
      aiAutoAccepted,
      aiAutoCredit,
      aiAwardedCredit,
      provisionalCredit,
    })
    answersWithVerdict.push(saved)
  }

  const totalQuestions = keyQuestions.length
  const rawScore = Math.round((totalCorrect / totalQuestions) * 100)
  const score = Math.min(100, rawScore)

  let remarks = 'Needs improvement.'
  if (score >= 90) remarks = 'Excellent performance!'
  else if (score >= 80) remarks = 'Very good work!'
  else if (score >= 70) remarks = 'Good job!'
  else if (score >= 60) remarks = 'Satisfactory performance.'

  const needsReview = answersWithVerdict.some((answer) => answer.needsReview || answer.missing)
  const reviewStatus = 'pending_review'
  const claimCode = userId ? null : generateClaimCode()

  const { data: existingRows, error: existingError } = await admin
    .from('students')
    .select('id')
    .eq('answer_key_id', quizId)
    .eq('student_id', studentId)
    .limit(1)

  if (existingError) {
    res.status(500).json({ error: 'Unable to check existing submissions' })
    return
  }
  if (existingRows && existingRows.length > 0) {
    res.status(409).json({ error: 'You have already submitted answers for this quiz.' })
    return
  }

  const { data: inserted, error: insertError } = await admin
    .from('students')
    .insert({
      fullname,
      student_id: studentId,
      answer_key_id: quizId,
      answers: answersWithVerdict,
      image_url: imageUrl,
      score,
      remarks,
      needs_review: needsReview,
      review_status: reviewStatus,
      finalized_at: null,
      user_id: userId,
      claim_code_hash: claimCode ? hashClaimCode(claimCode) : null,
    })
    .select('id')
    .single()

  if (insertError) {
    const duplicate =
      insertError.code === '23505' || /duplicate key|unique constraint/i.test(insertError.message)
    if (duplicate) {
      res.status(409).json({ error: 'You have already submitted answers for this quiz.' })
      return
    }
    console.error('Student submission insert failed:', insertError)
    res.status(500).json({ error: 'Unable to save your submission. Please try again.' })
    return
  }

  res.status(200).json({
    success: true,
    studentRecordId: inserted?.id,
    feedbackReleased: false,
    pendingRelease: true,
    reviewStatus,
    message:
      'Submission received. Your score and feedback will be available after instructor review and feedback release.',
    ...(claimCode ? { claimCode } : {}),
  })
}
