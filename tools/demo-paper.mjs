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
    title: '[DEMO] Grading review with missed question',
    description: 'Seeded AI suggestion, accepted abbreviation, and a missing answer to check from the image.',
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
          question_text: 'The computer input device with letter keys that you press to type words is a ________.',
          correct_answer: 'Keyboard',
          answer_type: 'fill_blank',
          options: [],
          points: 1,
          accepted_answers: [],
          grading_note: 'Keyboard only.',
        },
        {
          question_number: 2,
          question_text: 'Replace big with a word that has a similar meaning: "The elephant is a ________ animal."',
          correct_answer: 'Huge',
          answer_type: 'fill_blank',
          options: [],
          points: 1,
          accepted_answers: ['Large'],
          grading_note: 'Large is accepted as an exact equivalent.',
        },
        {
          question_number: 3,
          question_text: 'The computer component that carries out program instructions is the ________.',
          correct_answer: 'Central Processing Unit',
          answer_type: 'fill_blank',
          options: [],
          points: 1,
          accepted_answers: ['CPU'],
          grading_note: 'CPU is accepted as the abbreviation.',
        },
        {
          question_number: 4,
          question_text: 'The process by which plants use sunlight to make food is called ________.',
          correct_answer: 'Photosynthesis',
          answer_type: 'fill_blank',
          options: [],
          points: 1,
          accepted_answers: [],
          grading_note: 'Photosynthesis only.',
        },
      ],
      metadata: { total_questions: 4, subject: 'Demo', difficulty: 'Easy', instructions: '' },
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
    score: 75,
    remarks: 'Good job!',
    needs_review: true,
    review_status: 'pending_review',
    finalized_at: null,
    answers: [
      {
        questionNumber: 1,
        selectedAnswer: 'Keyboard',
        correctAnswer: 'Keyboard',
        isCorrect: true,
        needsReview: false,
        missing: false,
        gradedBy: 'exact',
        aiExplanation: 'Exact match with the answer key.',
      },
      {
        questionNumber: 2,
        selectedAnswer: 'Large',
        correctAnswer: 'Huge',
        isCorrect: true,
        needsReview: true,
        missing: false,
        provisionalCredit: true,
        aiVerdict: 'correct',
        aiAutoAccepted: false,
        aiAutoCredit: false,
        aiAwardedCredit: true,
        gradedBy: 'ai-suggest',
        aiExplanation: 'Large works as a synonym for the required word.',
      },
      {
        questionNumber: 3,
        selectedAnswer: 'CPU',
        correctAnswer: 'Central Processing Unit',
        isCorrect: true,
        needsReview: false,
        missing: false,
        gradedBy: 'exact',
        aiExplanation: 'Exact match with an accepted answer.',
      },
      {
        questionNumber: 4,
        selectedAnswer: 'Check original image',
        correctAnswer: 'Photosynthesis',
        isCorrect: false,
        needsReview: true,
        missing: true,
        gradedBy: 'review',
        aiExplanation: 'No response found - check original image.',
      },
    ],
    claim_code_hash: createHash('sha256')
      .update(randomBytes(4).toString('hex').toUpperCase())
      .digest('hex'),
  },
})

console.log(`Demo quiz id: ${quiz.id}`)
console.log(`Demo paper id: ${studentRows[0].id}`)
console.log('Flow: open My Students, resolve the missing Q4, review AI-credited Q2, finalize, release feedback, then verify the student result.')
console.log(`Reset with: node tools/demo-paper.mjs --reset --quiz-id ${quiz.id}`)
