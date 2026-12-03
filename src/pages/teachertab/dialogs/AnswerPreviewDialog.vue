<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useStudentsStore, type Student } from '@/stores/studentsData'
import { useAnswerKeysStore } from '@/stores/answerKeysData'
import { getScoreColor, formatFullDate } from '@/pages/student/utils/helpers'
import { getAnswerCardClass, getCorrectAnswerForQuestion, getAnswerValue } from '@/pages/student/utils/getHelpers'

// Props
interface Props {
  modelValue: boolean
  student: Student | null
  quizTitle?: string
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: false,
  student: null,
  quizTitle: 'Unknown Quiz'
})

// Emits
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  updated: [student: Student]
  deleted: [id: number]
}>()

// Stores
const answerKeysStore = useAnswerKeysStore()
const studentsStore = useStudentsStore()

const reviewingQuestion = ref<number | null>(null)
const confirmingAiIncorrect = ref(false)
const finalizing = ref(false)
const aiCreditOnly = ref(false)
const reviewNotes = ref<Record<number, string>>({})
const snackbar = ref(false)
const snackbarText = ref('')
const snackbarColor = ref<'success' | 'error'>('success')
const confirmDelete = ref(false)
const showClaimManager = ref(false)
const targetUserId = ref('')
const deleting = ref(false)
const managingClaim = ref(false)

const claimLocked = computed(() =>
  !!props.student && !props.student.user_id && !!props.student.claim_code_hash
)

const answerKeyData = computed(() => {
  if (!props.student?.answer_key_id) return null
  return answerKeysStore.answerKeys.find(ak => ak.id === props.student?.answer_key_id)
})

// Ensure answer keys are loaded when dialog opens
watch(() => props.modelValue, async (isOpen) => {
  if (isOpen && answerKeysStore.answerKeys.length === 0) {
    await answerKeysStore.fetchAnswerKeys()
  }
})

const getQuestionNumber = (key: string): number => {
  const num = key.match(/\\d+/)
  return num ? parseInt(num[0]) : 1
}

const getAIComparison = (_questionNumber: number, answerObj?: any) => {
  if (answerObj?.reviewedVerdict) return undefined
  if (answerObj && typeof answerObj.aiExplanation === 'string') {
    return {
      areEquivalent: !!answerObj.isCorrect,
      explanation: answerObj.aiExplanation
    }
  }
  return undefined
}

// Get the correct answers for this student's quiz
const correctAnswers = computed(() => {
  if (!answerKeyData.value?.answer_keys) return null

  try {
    // Handle different formats of answer keys
    if (Array.isArray(answerKeyData.value.answer_keys)) {
      return answerKeyData.value.answer_keys
    }

    if (typeof answerKeyData.value.answer_keys === 'object') {
      if ('answers' in answerKeyData.value.answer_keys) {
        return answerKeyData.value.answer_keys.answers
      }
      if ('questions' in answerKeyData.value.answer_keys) {
        return answerKeyData.value.answer_keys.questions
      }
      return answerKeyData.value.answer_keys
    }

    return null
  } catch (error) {
    console.error('Error parsing correct answers:', error)
    return null
  }
})

// Computed properties
const parsedAnswers = computed(() => {
  if (!props.student?.answers) return []

  try {
    let studentAnswers: any[] = []

    // Handle different answer formats
    if (Array.isArray(props.student.answers)) {
      studentAnswers = props.student.answers
    } else if (typeof props.student.answers === 'object') {
      // If it's an object, try to convert it to array or extract answers
      if ('answers' in props.student.answers) {
        studentAnswers = props.student.answers.answers
      } else {
        // If it's a flat object with question keys, convert to array
        studentAnswers = Object.entries(props.student.answers).map(([key, value]: [string, any]) => ({
          questionNumber: parseInt(key.replace(/\D/g, '')) || getQuestionNumber(key),
          ...value
        }))
      }
    }

    // Compare with correct answers and add comparison results
    return studentAnswers.map((studentAnswer, index) => {
      const questionNum = studentAnswer.questionNumber || (index + 1)
      let correctAnswer = null
      let isCorrect = false

      // 1. Stored verdict from grading time (authoritative — identical to what
      //    the student sees and what produced the stored score).
      const hasStoredVerdict = typeof studentAnswer.isCorrect === 'boolean'
      const storedCorrectText =
        typeof studentAnswer.correctAnswerText === 'string' ? studentAnswer.correctAnswerText
        : typeof studentAnswer.correctAnswer === 'string' ? studentAnswer.correctAnswer
        : null

      if (hasStoredVerdict) {
        isCorrect = studentAnswer.isCorrect
        const text = storedCorrectText ?? getCorrectAnswerForQuestion(questionNum, answerKeyData.value)
        if (text && text !== 'N/A') {
          correctAnswer = { correct_answer: text }
        }
      } else {
        // Legacy records without a stored verdict: deterministic exact match
        // (identical logic to the student view, no live AI — live AI is
        // non-deterministic and made the two views disagree).
        const correctAnswerValue = getCorrectAnswerForQuestion(questionNum, answerKeyData.value)
        if (correctAnswerValue !== 'N/A') {
          correctAnswer = { correct_answer: correctAnswerValue }
          const studentAnswerValue = getAnswerValue(studentAnswer)
          const correctStr = String(correctAnswerValue).toLowerCase().trim()
          const studentStr = String(studentAnswerValue).toLowerCase().trim()
          isCorrect = correctStr === studentStr
        }
      }

      const result = {
        ...studentAnswer,
        selectedAnswer: getAnswerValue(studentAnswer),
        questionNumber: questionNum,
        correctAnswer: correctAnswer,
        isCorrect: isCorrect,
        aiExplanation: studentAnswer.aiExplanation,
        aiAutoAccepted: studentAnswer.aiAutoAccepted,
        aiAutoCredit: studentAnswer.aiAutoCredit,
        provisionalCredit: studentAnswer.provisionalCredit,
        reviewedByUserId: studentAnswer.reviewedByUserId,
        reviewNote: studentAnswer.reviewNote
      }

      return result
    })

  } catch (error) {
    console.error('Error parsing answers:', error)
    return []
  }
})

const questionList = computed(() => {
  const questions = Array.isArray(correctAnswers.value) ? correctAnswers.value : []
  return questions.map((question: any, index: number) => ({
    questionNumber: Number(question?.question_number) || index + 1,
    questionText: String(question?.question_text || ''),
    correctAnswerText: String(question?.correct_answer || ''),
    acceptedAnswers: Array.isArray(question?.accepted_answers) ? question.accepted_answers : [],
    gradingNote: String(question?.grading_note || '')
  }))
})

const isPendingAnswer = (answer: any): boolean =>
  answer?.needsReview === true ||
  answer?.provisionalCredit === true ||
  answer?.missing === true

const questionRows = computed(() => {
  const storedByQuestion = new Map<number, any>(
    parsedAnswers.value.map(item => [item.questionNumber, item] as [number, any])
  )

  const rows = questionList.value.length
    ? questionList.value.map(question => {
        const stored = storedByQuestion.get(question.questionNumber)
        if (stored) {
          return {
            ...question,
            ...stored,
            correctAnswer: stored.correctAnswer || { correct_answer: question.correctAnswerText },
            omitted: false,
            pending: isPendingAnswer(stored)
          }
        }
        return {
          ...question,
          selectedAnswer: 'Check original image',
          isCorrect: false,
          needsReview: true,
          provisionalCredit: false,
          aiExplanation: '',
          correctAnswer: { correct_answer: question.correctAnswerText },
          omitted: true,
          pending: true
        }
      })
    : parsedAnswers.value.map(item => ({
        ...item,
        questionText: '',
        acceptedAnswers: [],
        gradingNote: '',
        omitted: false,
        pending: isPendingAnswer(item)
      }))

  return [...rows].sort((a: any, b: any) => {
    if (a.pending !== b.pending) return a.pending ? -1 : 1
    return Number(a.questionNumber) - Number(b.questionNumber)
  })
})

const visibleQuestionRows = computed(() =>
  aiCreditOnly.value
    ? questionRows.value.filter((answer: any) => answer.aiAwardedCredit === true)
    : questionRows.value
)

const reviewCounts = computed(() => {
  const pending = questionRows.value.filter((answer: any) => answer.pending).length
  return { graded: questionRows.value.length - pending, pending }
})

const paperPending = computed(() =>
  (props.student?.review_status || 'finalized') === 'pending_review'
)

const reviewAnswer = async (answer: any, verdict: 'correct' | 'incorrect') => {
  const student = props.student
  if (!student?.id || !answer) return

  const questionNumber = Number(answer.questionNumber)
  if (!Number.isInteger(questionNumber) || questionNumber <= 0) return

  reviewingQuestion.value = questionNumber

  try {
    const { data, error } = await studentsStore.reviewAnswer(
      student.id,
      questionNumber,
      verdict,
      reviewNotes.value[questionNumber] || ''
    )

    if (error || !data) {
      snackbarText.value = error || 'Unable to save review'
      snackbarColor.value = 'error'
      snackbar.value = true
      return
    }

    emit('updated', data as Student)
    snackbarText.value = verdict === 'correct' ? 'Answer approved and logged' : 'Answer overridden and logged'
    snackbarColor.value = 'success'
    snackbar.value = true
  } finally {
    reviewingQuestion.value = null
  }
}

const aiIncorrectRows = computed(() =>
  questionRows.value.filter((answer: any) =>
    answer.aiVerdict === 'incorrect' &&
    answer.needsReview === true &&
    !answer.reviewedVerdict &&
    answer.aiAwardedCredit !== true
  )
)

const confirmAllAiIncorrect = async () => {
  const student = props.student
  if (!student?.id || aiIncorrectRows.value.length === 0) return

  confirmingAiIncorrect.value = true
  try {
    const { data, error } = await studentsStore.confirmAiIncorrect(student.id)
    if (error || !data) {
      snackbarText.value = error || 'Unable to confirm AI-incorrect answers'
      snackbarColor.value = 'error'
      snackbar.value = true
      return
    }

    emit('updated', data as Student)
    snackbarText.value = 'AI-incorrect answers confirmed and logged'
    snackbarColor.value = 'success'
    snackbar.value = true
  } finally {
    confirmingAiIncorrect.value = false
  }
}

const finalizePaper = async () => {
  const student = props.student
  if (!student?.id) return

  finalizing.value = true
  try {
    const { data, error } = await studentsStore.finalizePaper(student.id)
    if (error || !data) {
      snackbarText.value = error || 'Unable to finalize paper'
      snackbarColor.value = 'error'
      snackbar.value = true
      return
    }
    emit('updated', data as Student)
    snackbarText.value = 'Paper finalized. Score can now be released.'
    snackbarColor.value = 'success'
    snackbar.value = true
  } finally {
    finalizing.value = false
  }
}

const reopenPaper = async () => {
  const student = props.student
  if (!student?.id) return

  finalizing.value = true
  try {
    const { data, error } = await studentsStore.reopenPaper(student.id)
    if (error || !data) {
      snackbarText.value = error || 'Unable to reopen paper'
      snackbarColor.value = 'error'
      snackbar.value = true
      return
    }
    emit('updated', data as Student)
    snackbarText.value = 'Paper reopened for review.'
    snackbarColor.value = 'success'
    snackbar.value = true
  } finally {
    finalizing.value = false
  }
}

const deleteRecord = async () => {
  const student = props.student
  if (!student?.id) return

  deleting.value = true
  try {
    const { error } = await studentsStore.deleteStudent(student.id)
    if (error) {
      snackbarText.value = error
      snackbarColor.value = 'error'
      snackbar.value = true
      return
    }

    confirmDelete.value = false
    emit('deleted', student.id)
    closeDialog()
  } finally {
    deleting.value = false
  }
}

const openClaimManager = () => {
  targetUserId.value = props.student?.user_id || ''
  showClaimManager.value = true
}

const relinkRecord = async () => {
  const student = props.student
  if (!student?.id || !targetUserId.value.trim()) return

  managingClaim.value = true
  try {
    const { data, error } = await studentsStore.relinkStudentRecord(student.id, targetUserId.value)
    if (error || !data) {
      snackbarText.value = error || 'Unable to re-link this submission'
      snackbarColor.value = 'error'
      snackbar.value = true
      return
    }

    emit('updated', data as Student)
    showClaimManager.value = false
    snackbarText.value = 'Submission re-linked to the student account'
    snackbarColor.value = 'success'
    snackbar.value = true
  } finally {
    managingClaim.value = false
  }
}

const clearClaim = async () => {
  const student = props.student
  if (!student?.id) return

  managingClaim.value = true
  try {
    const { data, error } = await studentsStore.clearStudentClaim(student.id)
    if (error || !data) {
      snackbarText.value = error || 'Unable to clear this claim lock'
      snackbarColor.value = 'error'
      snackbar.value = true
      return
    }

    emit('updated', data as Student)
    showClaimManager.value = false
    snackbarText.value = 'Claim lock cleared. The student can now link this result.'
    snackbarColor.value = 'success'
    snackbar.value = true
  } finally {
    managingClaim.value = false
  }
}

const closeDialog = () => {
  emit('update:modelValue', false)
}

// Helper functions are imported from utility files
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    @update:model-value="$emit('update:modelValue', $event)"
    max-width="900"
    scrollable
  >
    <v-card v-if="student">
      <v-card-title class="d-flex align-center pa-4">
        <v-avatar class="me-3">
          <v-img
            v-if="student.image_url"
            :src="student.image_url"
            alt="Student"
          ></v-img>
          <v-icon v-else>mdi-account</v-icon>
        </v-avatar>
        <div>
          <div class="text-h6 d-flex align-center">
            {{ student.fullname }}
            <v-chip
              v-if="paperPending"
              color="warning"
              size="x-small"
              variant="tonal"
              class="ms-2"
              prepend-icon="mdi-alert"
            >
              Pending review
            </v-chip>
            <v-chip
              v-else
              color="success"
              size="x-small"
              variant="tonal"
              class="ms-2"
              prepend-icon="mdi-check-decagram"
            >
              Finalized
            </v-chip>
            <v-chip
              v-if="claimLocked"
              color="error"
              size="x-small"
              variant="tonal"
              class="ms-2"
              prepend-icon="mdi-lock"
            >
              Claim locked
            </v-chip>
          </div>
          <div class="text-subtitle-2 text-medium-emphasis">Student ID: {{ student.student_id }}</div>
        </div>
        <v-spacer></v-spacer>
        <v-btn icon="mdi-close" variant="text" @click="closeDialog"></v-btn>
      </v-card-title>

      <v-divider></v-divider>

      <!-- Student Info Section -->
      <v-card-text class="pa-4">
        <v-row class="mb-4">
          <v-col cols="12" md="6">
            <v-card variant="outlined" class="pa-3">
              <div class="text-subtitle-2 text-medium-emphasis mb-2">Quiz Information</div>
              <div><strong>Quiz:</strong> {{ quizTitle }}</div>
              <div><strong>Submitted:</strong> {{ formatFullDate(student.created_at) }}</div>
              <div><strong>Linked account:</strong> {{ student.user_id || 'Unclaimed' }}</div>
            </v-card>
          </v-col>
          <v-col cols="12" md="6">
            <v-card variant="outlined" class="pa-3">
              <div class="text-subtitle-2 text-medium-emphasis mb-2">Review Status</div>
              <div v-if="paperPending" class="text-body-2">
                <strong>{{ reviewCounts.graded }} graded, {{ reviewCounts.pending }} pending</strong>
                <div class="text-caption text-medium-emphasis">
                  Score is hidden until every item is resolved and the paper is finalized.
                </div>
              </div>
              <div v-else class="d-flex align-center mb-1">
                <strong class="me-2">Score:</strong>
                <v-chip
                  v-if="student.score !== null"
                  :color="getScoreColor(student.score)"
                  size="small"
                >
                  {{ student.score }}%
                </v-chip>
                <v-chip v-else color="grey" size="small" variant="outlined">
                  Not graded
                </v-chip>
              </div>
              <div v-if="student.remarks">
                <strong>Remarks:</strong> {{ student.remarks }}
              </div>
              <div v-else class="text-medium-emphasis">No remarks</div>
            </v-card>
          </v-col>
        </v-row>

        <div v-if="correctAnswers" class="mb-4">
          <v-card variant="outlined" class="pa-3">
            <div class="text-subtitle-2 text-medium-emphasis mb-2">Review Progress</div>
            <div class="text-h6 font-weight-bold">
              {{ reviewCounts.graded }} graded, {{ reviewCounts.pending }} pending
            </div>
            <div class="text-caption text-medium-emphasis">
              {{ questionRows.length }} question rows shown; omitted answers require checking the original image.
            </div>
          </v-card>
        </div>

        <!-- Answers Section -->
        <div v-if="questionRows && questionRows.length > 0">
          <div class="d-flex align-center justify-space-between mb-2">
            <h3 class="text-h6">Student Answers</h3>
            <v-chip size="small" color="primary" variant="outlined">
              {{ visibleQuestionRows.length }} of {{ questionRows.length }} Questions
            </v-chip>
          </div>
          <v-btn
            v-if="paperPending && aiIncorrectRows.length > 0"
            color="warning"
            variant="tonal"
            prepend-icon="mdi-check-all"
            class="mb-4"
            :loading="confirmingAiIncorrect"
            @click="confirmAllAiIncorrect"
          >
            Confirm all AI-incorrect ({{ aiIncorrectRows.length }})
          </v-btn>
          <div class="mb-4">
            <v-checkbox
              v-model="aiCreditOnly"
              label="AI awarded credit only"
              density="compact"
              hide-details
            ></v-checkbox>
          </div>

          <!-- Answer Cards -->
          <v-row>
            <v-col
              v-for="(answer, index) in visibleQuestionRows"
              :key="`question-${answer.questionNumber || index}`"
              cols="12"
              md="6"
              lg="4"
            >
              <v-card
                variant="outlined"
                class="answer-card"
                :class="[
                  answer.needsReview ? 'border-warning' :
                  (answer.correctAnswer && answer.isCorrect) ? 'border-success' :
                  (answer.correctAnswer && !answer.isCorrect) ? 'border-error' :
                  getAnswerCardClass(answer)
                ]"
              >
                <v-card-title class="d-flex align-center justify-space-between pa-3">
                  <span class="text-subtitle-1">Question {{ answer.questionNumber || (Number(index) + 1) }}
  
                  </span>
                  <div class="d-flex align-center">
                    <!-- Correct/Incorrect indicator -->
                    <v-tooltip v-if="answer.correctAnswer" :text="answer.isCorrect ? 'Correct Answer' : 'Incorrect Answer'">
                      <template #activator="{ props }">
                        <v-icon
                          v-bind="props"
                          :color="answer.isCorrect ? 'green' : 'red'"
                          size="20"
                          class="me-2"
                        >
                          {{ answer.isCorrect ? 'mdi-check-circle' : 'mdi-close-circle' }}
                        </v-icon>
                      </template>
                    </v-tooltip>

                    <!-- Manual edit indicator - only show if not showing correct/incorrect indicator -->
                    <v-tooltip v-if="answer.isManuallyEdited && !answer.correctAnswer" text="Answer was manually edited by teacher">
                      <template #activator="{ props }">
                        <v-icon v-bind="props" color="warning" size="18">mdi-pencil</v-icon>
                      </template>
                    </v-tooltip>
                  </div>
                </v-card-title>

                <v-divider></v-divider>

                <v-card-text class="pa-3">
                  <div v-if="answer.questionText" class="mb-2">
                    <div class="text-caption text-medium-emphasis mb-1">Question:</div>
                    <div class="text-body-2">{{ answer.questionText }}</div>
                  </div>
                  <div v-if="answer.gradingNote" class="mb-2">
                    <div class="text-caption text-medium-emphasis mb-1">Grading rule:</div>
                    <div class="text-body-2">{{ answer.gradingNote }}</div>
                  </div>
                  <!-- Selected Answer -->
                  <div class="mb-2">
                    <div class="text-caption text-medium-emphasis mb-1">Student's Answer:</div>
                    <v-chip
                      :color="answer.omitted ? 'grey' : (answer.isCorrect ? 'green' : 'red')"
                      size="small"
                      variant="elevated"
                    >
                      {{ answer.selectedAnswer || 'No answer' }}
                    </v-chip>
                  </div>

                  <!-- Correct Answer -->
                  <div v-if="answer.correctAnswer" class="mb-2">
                    <div class="text-caption text-medium-emphasis mb-1">Correct Answer:</div>
                    <v-chip
                      color="green"
                      size="small"
                      variant="outlined"
                    >
                      {{ answer.correctAnswer.correct_answer || answer.correctAnswer.correctAnswer || answer.correctAnswer.answer || answer.correctAnswer }}
                    </v-chip>
                  </div>

                  <!-- Review status -->
                  <div class="d-flex flex-wrap gap-1 mb-2">
                    <v-chip
                      v-if="answer.missing || answer.omitted"
                      size="x-small"
                      color="grey"
                      variant="tonal"
                      prepend-icon="mdi-image-search"
                    >
                      Check original image
                    </v-chip>
                    <v-chip
                      v-else-if="answer.aiAwardedCredit"
                      size="x-small"
                      color="info"
                      variant="tonal"
                      prepend-icon="mdi-robot"
                    >
                      AI credited this answer
                    </v-chip>
                    <v-chip
                      v-else-if="answer.provisionalCredit"
                      size="x-small"
                      color="info"
                      variant="tonal"
                      prepend-icon="mdi-robot"
                    >
                      AI provisional credit
                    </v-chip>
                    <v-chip
                      v-else-if="answer.needsReview"
                      size="x-small"
                      color="warning"
                      variant="tonal"
                      prepend-icon="mdi-alert"
                    >
                      Needs review
                    </v-chip>
                    <v-chip
                      v-else-if="answer.reviewedBy === 'teacher'"
                      size="x-small"
                      color="success"
                      variant="tonal"
                      prepend-icon="mdi-check-decagram"
                    >
                      {{
                        answer.reviewedVerdict === 'correct'
                          ? 'Teacher approved'
                          : answer.reviewedVerdict === 'incorrect'
                            ? 'Teacher overrode'
                            : 'Teacher reviewed'
                      }}
                    </v-chip>
                    <v-chip
                      v-else-if="answer.aiAutoAccepted"
                      size="x-small"
                      color="info"
                      variant="tonal"
                      prepend-icon="mdi-robot"
                    >
                      AI auto-accepted
                    </v-chip>
                  </div>

                  <!-- Teacher review actions -->
                  <div class="d-flex gap-2 mb-2">
                    <v-btn
                      size="small"
                      color="success"
                      variant="tonal"
                      prepend-icon="mdi-check"
                      :loading="reviewingQuestion === answer.questionNumber"
                      :disabled="
                        (reviewingQuestion !== null && reviewingQuestion !== answer.questionNumber) ||
                        (answer.isCorrect && !answer.needsReview && !answer.provisionalCredit)
                      "
                      @click="reviewAnswer(answer, 'correct')"
                    >
                      Approve
                    </v-btn>
                    <v-btn
                      size="small"
                      color="error"
                      variant="tonal"
                      prepend-icon="mdi-close"
                      :loading="reviewingQuestion === answer.questionNumber"
                      :disabled="
                        (reviewingQuestion !== null && reviewingQuestion !== answer.questionNumber) ||
                        (!answer.isCorrect && !answer.needsReview && !answer.provisionalCredit)
                      "
                      @click="reviewAnswer(answer, 'incorrect')"
                    >
                      Override
                    </v-btn>
                  </div>

                  <v-text-field
                    v-model="reviewNotes[answer.questionNumber]"
                    label="Review note (logged)"
                    variant="outlined"
                    density="compact"
                    hide-details
                    class="mb-3"
                  ></v-text-field>

                  <!-- AI Explanation (if available) -->
                  <div
                    v-if="getAIComparison(answer.questionNumber, answer)"
                    class="text-caption text-medium-emphasis mt-2"
                  >
                    <v-icon size="x-small" class="mr-1">mdi-robot</v-icon>
                    {{ getAIComparison(answer.questionNumber, answer)?.explanation }}
                  </div>

                  <!-- Alternative Options (if available) -->
                  <div v-if="answer.alternatives && answer.alternatives.length > 0" class="mt-3">
                    <div class="text-caption text-medium-emphasis mb-2">Alternative Options:</div>
                    <div class="d-flex flex-wrap gap-1">
                      <v-chip
                        v-for="(alt, altIndex) in answer.alternatives"
                        :key="`alt-${altIndex}`"
                        size="x-small"
                        color="grey"
                        variant="outlined"
                      >
                        {{ alt }}
                      </v-chip>
                    </div>
                  </div>
                </v-card-text>
              </v-card>
            </v-col>
          </v-row>
        </div>

        <!-- No Answers State -->
        <div v-else-if="questionRows.length === 0" class="text-center py-8">
          <v-icon size="64" color="grey-lighten-1" class="mb-4">mdi-help-circle-outline</v-icon>
          <div class="text-h6 text-medium-emphasis mb-2">No Answers Available</div>
          <div class="text-body-2 text-medium-emphasis">
            This student hasn't submitted any answers yet.
          </div>
        </div>


      </v-card-text>

      <v-card-actions class="pa-4">
        <v-btn color="info" variant="tonal" prepend-icon="mdi-link-variant" @click="openClaimManager">
          Re-link / reset claim
        </v-btn>
        <v-btn
          v-if="paperPending"
          color="primary"
          variant="flat"
          prepend-icon="mdi-check-decagram"
          :loading="finalizing"
          :disabled="reviewCounts.pending > 0"
          @click="finalizePaper"
        >
          Finalize paper
        </v-btn>
        <v-btn
          v-else
          color="warning"
          variant="tonal"
          prepend-icon="mdi-restore"
          :loading="finalizing"
          @click="reopenPaper"
        >
          Reopen review
        </v-btn>
        <v-spacer></v-spacer>
        <v-btn color="error" variant="text" prepend-icon="mdi-delete" @click="confirmDelete = true">
          Delete submission
        </v-btn>
        <v-btn color="grey" variant="text" @click="closeDialog">
          Close
        </v-btn>
      </v-card-actions>
    </v-card>

    <v-dialog v-model="confirmDelete" max-width="450">
      <v-card>
        <v-card-title>Delete submission</v-card-title>
        <v-card-text>
          Delete this submission for {{ student?.fullname }}? This cannot be undone.
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn variant="text" :disabled="deleting" @click="confirmDelete = false">Cancel</v-btn>
          <v-btn color="error" variant="flat" :loading="deleting" @click="deleteRecord">Delete</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="showClaimManager" max-width="600">
      <v-card>
        <v-card-title>Manage claim</v-card-title>
        <v-card-text>
          <p class="text-body-2 text-medium-emphasis mb-4">
            Re-link this submission to a verified student account by entering that account's user ID.
            If the student cannot be identified, clear the claim lock only after confirming ownership.
          </p>
          <v-text-field
            v-model="targetUserId"
            label="Student account user ID"
            variant="outlined"
            autocomplete="off"
            :disabled="managingClaim"
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn variant="text" :disabled="managingClaim" @click="showClaimManager = false">
            Cancel
          </v-btn>
          <v-btn
            color="warning"
            variant="tonal"
            :loading="managingClaim"
            :disabled="!student?.id || !!student.user_id"
            @click="clearClaim"
          >
            Clear lock
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            :loading="managingClaim"
            :disabled="!targetUserId.trim()"
            @click="relinkRecord"
          >
            Re-link
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="snackbar" :color="snackbarColor" timeout="2500">
      {{ snackbarText }}
    </v-snackbar>
  </v-dialog>
</template>



<style scoped>
.answer-card {
  transition: all 0.2s ease-in-out;
  min-height: 200px;
}

.answer-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(var(--app-color-background-rgb), 0.5);
}

.border-warning {
  border-left: 4px solid rgb(var(--v-theme-warning)) !important;
}

.border-error {
  border-left: 4px solid rgb(var(--v-theme-error)) !important;
}

.border-success {
  border-left: 4px solid rgb(var(--v-theme-success)) !important;
}

pre {
  font-size: 12px;
  max-height: 300px;
  overflow-y: auto;
}
</style>
