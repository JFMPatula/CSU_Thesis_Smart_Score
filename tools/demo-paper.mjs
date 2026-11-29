#!/usr/bin/env node
import { createHash, randomBytes } from 'node:crypto'

const args = process.argv.slice(2)

function arg(name, fallback = '') {
  const index = args.indexOf(`--${name}`)
  return index !== -1 && args[index + 1] ? args[index + 1] : fallback
}

function hasFlag(name) {
  return args.includes(`--${name}`)
}

if (hasFlag('help') || (!hasFlag('seed') && !hasFlag('reset'))) {
  console.log([
    'Usage:',
    '  node tools/demo-paper.mjs --seed --teacher-id <uuid>',
    '  node tools/demo-paper.mjs --reset --quiz-id <id>',
    'Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
  ].join('\n'))
  process.exit(0)
}

const supabaseUrl = process.env.SUPABASE_URL || ''
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
if (!supabaseUrl || !serviceKey) {
  console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.')
  process.exit(1)
}

const headers = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  'Content-Type': 'application/json',
}

async function request(table, options = {}) {
  const query = options.query ? `?${options.query}` : ''
  const response = await fetch(`${supabaseUrl}/rest/v1/${table}${query}`, {
    method: options.method || 'GET',
    headers: {
      ...headers,
      ...(options.prefer ? { Prefer: options.prefer } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const text = await response.text()
  const data = text ? JSON.parse(text) : null
  if (!response.ok) {
    throw new Error(`${options.method || 'GET'} ${table} failed: ${response.status} ${text.slice(0, 300)}`)
  }
  return data
}

if (hasFlag('reset')) {
  const quizId = Number(arg('quiz-id'))
  if (!Number.isInteger(quizId) || quizId <= 0) {
    console.error('A valid --quiz-id is required for reset.')
    process.exit(1)
  }

  const quizzes = await request('answer_keys', {
    query: `id=eq.${quizId}&select=id,title`,
  })
  const quiz = quizzes[0]
  if (!quiz || !String(quiz.title).startsWith('[DEMO]')) {
    console.error('Refusing to reset: quiz is not a [DEMO] record.')
    process.exit(1)
  }

  await request('students', {
    method: 'DELETE',
    query: `answer_key_id=eq.${quizId}`,
    prefer: 'return=minimal',
  })
  await request('answer_keys', {
    method: 'DELETE',
    query: `id=eq.${quizId}`,
    prefer: 'return=minimal',
  })

  console.log(`Demo quiz ${quizId} and its submissions were removed.`)
  process.exit(0)
}

const teacherId = arg('teacher-id')
if (!teacherId) {
  console.error('--teacher-id is required so the instructor can review the seeded paper.')
  process.exit(1)
}

const stamp = Date.now()
const quizRows = await request('answer_keys', {
  method: 'POST',
  prefer: 'return=representation',
  body: {
    title: '[DEMO] Town vs Village grading review',
    description: 'Seeded AI suggestion with an incorrect term credited provisionally.',
    qr_link: '',
    is_active: true,
    created_by: teacherId,
    release_feedback: true,
    grading_mode: 'suggest',
    access_code: `DEMO${String(stamp).slice(-4)}`,
    answer_images: '',
    answer_keys: {
      questions: [
        {
          question_number: 1,
          question_text: 'What type of settlement is shown in the diagram?',
          correct_answer: 'Town',
          answer_type: 'fill_blank',
          options: [],
          points: 1,
          accepted_answers: ['City'],
          grading_note: 'Only Town or City counts. Village is a different settlement type.',
        },
      ],
      metadata: { total_questions: 1, subject: 'Demo', difficulty: 'Easy', instructions: '' },
    },
  },
})

const quiz = quizRows[0]
if (!quiz?.id) throw new Error('Demo quiz insert did not return an id')

const studentRows = await request('students', {
  method: 'POST',
  prefer: 'return=representation',
  body: {
    fullname: 'Demo Student',
    student_id: `DEMO-${stamp}`,
    answer_key_id: quiz.id,
    image_url: null,
    score: 100,
    remarks: 'Excellent performance!',
    needs_review: true,
    review_status: 'pending_review',
    finalized_at: null,
    answers: [
      {
        questionNumber: 1,
        selectedAnswer: 'Village',
        confidence: 0.92,
        alternatives: [],
        correctAnswer: 'Town',
        isCorrect: true,
        provisionalCredit: true,
        needsReview: true,
        aiConfidence: 0.91,
        aiVerdict: 'correct',
        aiAutoAccepted: false,
        aiAutoCredit: false,
        gradedBy: 'ai-suggest',
        aiExplanation: 'AI incorrectly credited Village as equivalent to Town.',
      },
    ],
    claim_code_hash: createHash('sha256')
      .update(randomBytes(4).toString('hex').toUpperCase())
      .digest('hex'),
  },
})

console.log(`Demo quiz id: ${quiz.id}`)
console.log(`Demo paper id: ${studentRows[0].id}`)
console.log('Flow: open My Students, filter Pending review + AI awarded credit, check the original image, override Q1 to incorrect, then finalize.')
console.log(`Reset with: node tools/demo-paper.mjs --reset --quiz-id ${quiz.id}`)
