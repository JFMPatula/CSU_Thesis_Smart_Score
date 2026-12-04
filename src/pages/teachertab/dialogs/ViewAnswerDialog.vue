<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useAnswerKeysStore, type AnswerKey } from '@/stores/answerKeysData'
import { useImageProcessor } from '@/pages/teachertab/composables/processImage'
import FullImageDialog from './FullImageDialog.vue'
import VuePdfEmbed from 'vue-pdf-embed'

interface AnswerKeyData {
  questions: Array<{
    question_number: number;
    question_text?: string;
    correct_answer: string;
    answer_type: 'multiple_choice' | 'true_false' | 'fill_blank' | 'essay' | 'matching';
    options?: string[];
    points?: number;
    accepted_answers?: string[];
    grading_note?: string;
  }>;
  metadata: {
    total_questions: number;
    subject?: string;
    difficulty?: string;
    instructions?: string;
  };
}

// Props
const model = defineModel<boolean>({ default: false })

// Stores
const answerKeysStore = useAnswerKeysStore()

// State
const loading = ref(false)
const saving = ref(false)
const numberOfQuestions = ref(10)
const individualAnswers = ref<{ [key: number]: string }>({})
const acceptedAnswers = ref<{ [key: number]: string }>({})
const gradingNotes = ref<{ [key: number]: string }>({})
const showFullImageDialog = ref(false)
const selectedAnswers = ref<Set<number>>(new Set())
const bulkDeleteMode = ref(false)
const metaForm = ref({
  title: '',
  description: '',
  is_active: true,
  release_feedback: false,
  access_code: ''
})

// Image upload state
const imageFile = ref<File | null>(null)
const imagePreview = ref<string | null>(null)
const isDragOver = ref(false)
const hasError = ref(false)
const errorMessage = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const imageProcessor = useImageProcessor()
const isProcessingImage = ref(false)

const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10MB
const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif']
const answerKeyData = ref<AnswerKeyData>({
  questions: [],
  metadata: {
    total_questions: 0,
    subject: '',
    difficulty: '',
    instructions: ''
  }
})

// Computed
const selectedAnswerKey = computed(() => answerKeysStore.selectedAnswerKey)
const isPdf = computed(() => {
  const path = selectedAnswerKey.value?.answer_images
  if (!path) return false
  return path.toLowerCase().endsWith('.pdf') || path.toLowerCase().includes('.pdf?')
})
const imageUrl = computed(() => {
  if (!selectedAnswerKey.value?.answer_images) return null

  const answerImages = selectedAnswerKey.value.answer_images

  // If it's already a full URL (starts with http), use it directly
  if (answerImages.startsWith('http')) {
    return answerImages
  }

  // Otherwise, generate the full URL using the store method
  return answerKeysStore.generateAnswerImageUrl(answerImages)
})

// For PDFs we still need the resolved URL, but we render it with a PDF viewer.
const pdfUrl = computed(() => (isPdf.value ? imageUrl.value : null))

const showingUpload = computed(() => !!imageFile.value && !!imagePreview.value)
const previewIsPdf = computed(() => !showingUpload.value && isPdf.value)
const previewSrc = computed(() => (showingUpload.value ? imagePreview.value : imageUrl.value))

// Watchers
watch(model, (isOpen) => {
  if (isOpen && selectedAnswerKey.value) {
    loadAnswerKeyData()
  } else {
    resetForm()
  }
})

// Methods
const generateAccessCode = () => Math.random().toString(36).slice(2, 8).toUpperCase()

const applyAnswerKeyData = (parsedData: any) => {
  // Ensure we always have a metadata object
  answerKeyData.value = {
    questions: parsedData.questions || [],
    metadata: {
      total_questions: parsedData.metadata?.total_questions || parsedData.questions?.length || 0,
      subject: parsedData.metadata?.subject || '',
      difficulty: parsedData.metadata?.difficulty || '',
      instructions: parsedData.metadata?.instructions || ''
    }
  }

  // Convert questions to individual answers format
  const answers: { [key: number]: string } = {}
  const accepted: { [key: number]: string } = {}
  const notes: { [key: number]: string } = {}
  answerKeyData.value.questions.forEach(q => {
    answers[q.question_number] = q.correct_answer
    accepted[q.question_number] = Array.isArray(q.accepted_answers) ? q.accepted_answers.join(', ') : ''
    notes[q.question_number] = q.grading_note || ''
  })
  individualAnswers.value = answers
  acceptedAnswers.value = accepted
  gradingNotes.value = notes
  numberOfQuestions.value = Math.max(answerKeyData.value.metadata.total_questions, 10)
}

const loadAnswerKeyData = () => {
  if (selectedAnswerKey.value) {
    metaForm.value = {
      title: selectedAnswerKey.value.title || '',
      description: selectedAnswerKey.value.description || '',
      is_active: selectedAnswerKey.value.is_active,
      release_feedback: selectedAnswerKey.value.release_feedback === true,
      access_code: selectedAnswerKey.value.access_code || ''
    }
  }

  imageFile.value = null
  imagePreview.value = null
  clearError()

  if (!selectedAnswerKey.value?.answer_keys) {
    answerKeyData.value = {
      questions: [],
      metadata: {
        total_questions: 0,
        subject: '',
        difficulty: '',
        instructions: ''
      }
    }
    individualAnswers.value = {}
    acceptedAnswers.value = {}
    gradingNotes.value = {}
    return
  }

  try {
    const parsedData = typeof selectedAnswerKey.value.answer_keys === 'string'
      ? JSON.parse(selectedAnswerKey.value.answer_keys)
      : selectedAnswerKey.value.answer_keys
    applyAnswerKeyData(parsedData)
  } catch (error) {
    console.error('Error parsing answer key data:', error)
    answerKeyData.value = {
      questions: [],
      metadata: {
        total_questions: 0,
        subject: '',
        difficulty: '',
        instructions: ''
      }
    }
    individualAnswers.value = {}
    acceptedAnswers.value = {}
    gradingNotes.value = {}
  }
}

const normalizeAnswerKeyData = (value: any) => {
  if (!value || typeof value !== 'object' || !Array.isArray(value.questions)) return value
  return {
    ...value,
    questions: value.questions.map((question: any) => ({
      ...question,
      accepted_answers: Array.isArray(question.accepted_answers)
        ? question.accepted_answers
        : question.acceptedAnswers
          ? String(question.acceptedAnswers).split(',').map((item: string) => item.trim()).filter(Boolean)
          : [],
      grading_note: question.grading_note ?? question.gradingNote ?? '',
    })),
  }
}

const validateFile = (file: File): boolean => {
  clearError()
  if (!ALLOWED_TYPES.includes(file.type.toLowerCase())) {
    setError('Please select a valid image file (JPG, PNG, or GIF)')
    return false
  }
  if (file.size > MAX_FILE_SIZE) {
    setError('File size must be less than 10MB')
    return false
  }
  return true
}

const setError = (message: string) => {
  errorMessage.value = message
  hasError.value = true
}

const clearError = () => {
  errorMessage.value = ''
  hasError.value = false
}

const onDragEnter = (e: DragEvent) => {
  e.preventDefault()
  e.stopPropagation()
  isDragOver.value = true
}

const onDragLeave = (e: DragEvent) => {
  e.preventDefault()
  e.stopPropagation()

  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const x = e.clientX
  const y = e.clientY

  if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) {
    isDragOver.value = false
  }
}

const onDragOver = (e: DragEvent) => {
  e.preventDefault()
  e.stopPropagation()
  isDragOver.value = true
}

const onDrop = (e: DragEvent) => {
  e.preventDefault()
  e.stopPropagation()
  isDragOver.value = false

  const files = e.dataTransfer?.files
  if (files && files.length > 0) {
    handleFileProcess(files[0])
  }
}

const openFileDialog = () => {
  fileInput.value?.click()
}

const handleFileSelect = (event: Event) => {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (file) {
    handleFileProcess(file)
  }
}

const handleFileProcess = async (file: File) => {
  if (!validateFile(file)) return

  try {
    isProcessingImage.value = true
    clearError()

    imageFile.value = file
    const reader = new FileReader()
    reader.onload = (e) => {
      imagePreview.value = e.target?.result as string
    }
    reader.readAsDataURL(file)

    // Process the image with AI to extract answer key data
    const result = await imageProcessor.processImage(file, false)

    if (result.answerKeyData) {
      const normalized = normalizeAnswerKeyData(result.answerKeyData)
      if (normalized?.questions?.length) {
        applyAnswerKeyData(normalized)
      }
    }
  } catch (error) {
    console.error('Error processing image:', error)
    setError('Failed to process image. Please try again.')
  } finally {
    isProcessingImage.value = false
  }
}

const removeImage = () => {
  imageFile.value = null
  imagePreview.value = null
}

const parseIndividualAnswers = () => {
  const questions = []
  const previousByNumber = new Map(
    answerKeyData.value.questions.map(question => [question.question_number, question] as const)
  )

  for (let i = 1; i <= numberOfQuestions.value; i++) {
    const answer = individualAnswers.value[i]
    if (answer && answer.trim()) {
      const previous = previousByNumber.get(i)
      questions.push({
        ...(previous || {}),
        question_number: i,
        question_text: previous?.question_text || '',
        correct_answer: answer.trim(),
        answer_type: previous?.answer_type || ('multiple_choice' as const),
        options: previous?.options || [],
        points: previous?.points || 1,
        accepted_answers: (acceptedAnswers.value[i] || '')
          .split(',')
          .map(item => item.trim())
          .filter(Boolean),
        grading_note: (gradingNotes.value[i] || '').trim()
      })
    }
  }

  answerKeyData.value.questions = questions
  answerKeyData.value.metadata.total_questions = questions.length
}

const hasValidAnswers = computed(() => {
  return Object.values(individualAnswers.value).some(answer => answer && answer.trim())
})

const ruleQuestions = computed(() =>
  Object.keys(individualAnswers.value)
    .map(Number)
    .filter(questionNumber => individualAnswers.value[questionNumber]?.trim())
    .sort((a, b) => a - b)
)

const canSave = computed(() => hasValidAnswers.value && metaForm.value.title.trim().length > 0)

const saveAnswerKey = async () => {
  if (!selectedAnswerKey.value?.id) {
    return
  }

  if (!canSave.value) {
    return
  }

  saving.value = true
  try {
    // Parse the individual answers first
    parseIndividualAnswers()

    const accessCode = metaForm.value.access_code.trim() || generateAccessCode()

    let nextImageUrl = selectedAnswerKey.value.answer_images

    // Upload new image if provided
    if (imageFile.value) {
      // Delete old image if exists
      if (selectedAnswerKey.value.answer_images) {
        const oldImagePath = answerKeysStore.extractImagePathFromUrl(selectedAnswerKey.value.answer_images)
        await answerKeysStore.deleteAnswerImage(oldImagePath)
      }

      // Upload new image
      const imagePath = `answer_key_${Date.now()}_${imageFile.value.name}`
      const uploadResult = await answerKeysStore.uploadAnswerImage(imageFile.value, imagePath)

      if (uploadResult.imageUrl) {
        nextImageUrl = uploadResult.imageUrl
      }
    }

    // Update the answer key details, answers and image
    await answerKeysStore.updateAnswerKey(selectedAnswerKey.value.id, {
      title: metaForm.value.title.trim(),
      description: metaForm.value.description,
      is_active: metaForm.value.is_active,
      release_feedback: metaForm.value.release_feedback,
      access_code: accessCode,
      answer_keys: answerKeyData.value,
      answer_images: nextImageUrl || undefined
    })

    imageFile.value = null
    imagePreview.value = null
    model.value = false
  } catch (error) {
    console.error('Error saving answer key:', error)
  } finally {
    saving.value = false
  }
}

const resetForm = () => {
  individualAnswers.value = {}
  numberOfQuestions.value = 10
  answerKeyData.value = {
    questions: [],
    metadata: {
      total_questions: 0,
      subject: '',
      difficulty: '',
      instructions: ''
    }
  }
  metaForm.value = {
    title: '',
    description: '',
    is_active: true,
    release_feedback: false,
    access_code: ''
  }
  imageFile.value = null
  imagePreview.value = null
  isDragOver.value = false
  isProcessingImage.value = false
  clearError()
}

const closeDialog = () => {
  model.value = false
}

const openFullImage = () => {
  // Only open the full image dialog for actual images.
  if (previewSrc.value && !previewIsPdf.value) {
    showFullImageDialog.value = true
  }
}

const openPdfInNewTab = () => {
  if (!pdfUrl.value) return
  window.open(pdfUrl.value, '_blank')
}

const downloadPdf = () => {
  if (!pdfUrl.value) return
  const a = document.createElement('a')
  a.href = pdfUrl.value
  a.download = `${(selectedAnswerKey.value?.title || 'answer-key')
    .replace(/[^a-z0-9]/gi, '_')
    .toLowerCase()}.pdf`
  a.target = '_blank'
  a.click()
}

const updateNumberOfQuestions = (newCount: string | number) => {
  const count = typeof newCount === 'string' ? parseInt(newCount) || 1 : newCount
  numberOfQuestions.value = Math.max(1, Math.min(100, count))
}

const clearAllAnswers = () => {
  individualAnswers.value = {}
}

const removeAnswer = (questionNumber: number) => {
  delete individualAnswers.value[questionNumber]
  parseIndividualAnswers()
}

const toggleBulkMode = () => {
  bulkDeleteMode.value = !bulkDeleteMode.value
  if (!bulkDeleteMode.value) {
    selectedAnswers.value.clear()
  }
}

const toggleAnswerSelection = (questionNum: number) => {
  if (selectedAnswers.value.has(questionNum)) {
    selectedAnswers.value.delete(questionNum)
  } else {
    selectedAnswers.value.add(questionNum)
  }
}

const selectAllAnswers = () => {
  selectedAnswers.value.clear()
  Object.keys(individualAnswers.value).forEach(key => {
    if (individualAnswers.value[parseInt(key)]) {
      selectedAnswers.value.add(parseInt(key))
    }
  })
}

const removeSelectedAnswers = () => {
  selectedAnswers.value.forEach(questionNum => {
    delete individualAnswers.value[questionNum]
  })
  selectedAnswers.value.clear()
  parseIndividualAnswers()
}
</script>

<template>
  <v-dialog v-model="model" max-width="1200px" persistent scrollable>
    <v-card>
      <v-card-title class="text-h5 font-weight-bold d-flex align-center">
        <v-icon class="mr-2" color="primary">mdi-eye</v-icon>
        View & Edit Answer Key
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" @click="closeDialog" />
      </v-card-title>

      <v-card-text class="pa-0">
        <v-container fluid>
          <!-- Answer Key Details -->
          <v-card v-if="selectedAnswerKey" variant="outlined" class="mb-6">
            <v-card-title class="text-h6">
              <v-icon class="mr-2">mdi-information-outline</v-icon>
              Answer Key Details
            </v-card-title>
            <v-card-text>
              <v-row>
                <v-col cols="12">
                  <v-text-field
                    v-model="metaForm.title"
                    label="Title *"
                    variant="outlined"
                    density="compact"
                    required
                  />
                </v-col>

                <v-col cols="12">
                  <v-textarea
                    v-model="metaForm.description"
                    label="Description"
                    variant="outlined"
                    density="compact"
                    rows="2"
                    counter="500"
                  />
                </v-col>

                <v-col cols="12" md="6">
                  <v-switch
                    v-model="metaForm.is_active"
                    label="Active"
                    color="primary"
                    inset
                    hide-details
                  />
                </v-col>

                <v-col cols="12" md="6">
                  <v-text-field
                    v-model="metaForm.access_code"
                    label="Access code *"
                    variant="outlined"
                    density="compact"
                    prepend-inner-icon="mdi-key-outline"
                    hint="Share this code with students to gate the quiz."
                    persistent-hint
                    autocomplete="off"
                  />
                </v-col>

                <v-col cols="12">
                  <v-switch
                    v-model="metaForm.release_feedback"
                    label="Release answer feedback to students"
                    color="primary"
                    inset
                    hint="When off, students only see that their submission was received; scores and feedback stay hidden."
                    persistent-hint
                  />
                </v-col>

                <v-col cols="12">
                  <v-alert
                    type="info"
                    variant="tonal"
                    density="comfortable"
                    icon="mdi-robot-outline"
                  >
                    AI grading mode: <strong>Suggest only</strong>. AI verdicts are suggestions; instructors confirm credit and review flagged answers before finalizing.
                  </v-alert>
                </v-col>
              </v-row>
            </v-card-text>
          </v-card>

          <!-- Answer Key Image -->
          <div class="mb-6">
            <v-card variant="outlined">
              <v-card-title class="text-h6 d-flex align-center justify-space-between">
                <span>
                  <v-icon class="mr-2">mdi-image</v-icon>
                  Answer Key Image
                </span>
                <v-chip v-if="imageFile" color="success" size="small" variant="outlined">
                  <v-icon start icon="mdi-check" />
                  New image
                </v-chip>
              </v-card-title>
              <v-card-text>
                <!-- Preview (current image or newly selected file) -->
                <div v-if="previewSrc && !previewIsPdf" class="text-center">
                  <v-hover v-slot="{ isHovering, props: hoverProps }">
                    <v-img
                      v-bind="hoverProps"
                      :src="previewSrc"
                      :alt="selectedAnswerKey?.title"
                      max-height="400"
                      contain
                      class="mx-auto cursor-pointer clickable-image"
                      :class="{ 'image-hover': isHovering }"
                      @click="openFullImage"
                    >
                    <template v-slot:placeholder>
                      <v-row
                        class="fill-height ma-0"
                        align="center"
                        justify="center"
                      >
                        <v-progress-circular
                          indeterminate
                          color="primary"
                        />
                      </v-row>
                    </template>
                    <template v-slot:error>
                      <v-row
                        class="fill-height ma-0"
                        align="center"
                        justify="center"
                      >
                        <v-icon size="48" color="error">mdi-alert-circle</v-icon>
                        <div class="text-body-2 ml-2">Failed to load image</div>
                      </v-row>
                    </template>
                  </v-img>
                  </v-hover>

                  <div class="text-caption mt-2 text-medium-emphasis">
                    Click to view fullscreen
                  </div>
                </div>
                <div v-else-if="previewIsPdf && pdfUrl" class="text-center">
                  <v-alert type="info" variant="tonal" class="mb-3" density="compact">
                    PDF answer key detected. Preview is shown below.
                  </v-alert>

                  <div class="pdf-preview mx-auto">
                    <VuePdfEmbed
                      :source="pdfUrl"
                      class="pdf-embed"
                    />
                  </div>

                  <div class="mt-3 d-flex justify-center gap-2 flex-wrap">
                    <v-btn
                      color="primary"
                      variant="outlined"
                      prepend-icon="mdi-open-in-new"
                      @click="openPdfInNewTab"
                      size="small"
                    >
                      Open PDF
                    </v-btn>
                    <v-btn
                      color="primary"
                      variant="flat"
                      prepend-icon="mdi-download"
                      @click="downloadPdf"
                      size="small"
                    >
                      Download
                    </v-btn>
                  </div>
                </div>
                <div v-else class="text-center pa-8">
                  <v-icon size="64" color="grey-lighten-2" class="mb-2">
                    mdi-image-off
                  </v-icon>
                  <div class="text-h6 text-medium-emphasis mb-2">
                    No Image Available
                  </div>
                  <div class="text-body-2 text-medium-emphasis">
                    Upload an answer sheet image below.
                  </div>
                </div>

                <v-divider class="my-4" />

                <!-- Upload -->
                <div class="text-subtitle-1 font-weight-medium mb-2">
                  <v-icon class="mr-2">mdi-cloud-upload</v-icon>
                  {{ previewSrc ? 'Replace Answer Sheet Image' : 'Upload Answer Sheet Image' }}
                </div>
                <div class="text-body-2 text-medium-emphasis mb-3">
                  Upload an image of the answer sheet. AI will automatically extract the answers and update the fields below.
                </div>

                <!-- Dropzone -->
                <div
                  class="dropzone"
                  :class="{ 'dragover': isDragOver, 'error': hasError, 'processing': isProcessingImage }"
                  @drop="onDrop"
                  @dragover="onDragOver"
                  @dragenter="onDragEnter"
                  @dragleave="onDragLeave"
                  @click="openFileDialog"
                >
                  <div class="dropzone-content">
                    <!-- Processing State -->
                    <div v-if="isProcessingImage" class="processing-state">
                      <v-progress-circular
                        :size="64"
                        :width="6"
                        color="primary"
                        indeterminate
                        class="mb-4"
                      />
                      <div class="text-h6 font-weight-medium mb-2">Processing Image...</div>
                      <div class="text-body-2 text-medium-emphasis">
                        {{ imageProcessor.currentStatus || 'Extracting answer key data...' }}
                      </div>
                      <v-progress-linear
                        v-if="imageProcessor.progress.value > 0"
                        :model-value="imageProcessor.progress.value"
                        class="mt-3"
                        color="primary"
                      />
                    </div>

                    <!-- Default State -->
                    <div v-else>
                      <div class="upload-icon-container">
                        <v-icon size="64" :color="isDragOver ? 'primary' : 'grey-darken-1'" class="upload-icon">
                          {{ isDragOver ? 'mdi-cloud-upload' : 'mdi-image-plus' }}
                        </v-icon>
                      </div>

                      <div class="text-h6 font-weight-medium mb-2" :class="{ 'text-primary': isDragOver }">
                        {{ isDragOver ? 'Drop image here' : 'Upload Answer Sheet' }}
                      </div>

                      <div class="text-body-2 mb-3" :class="isDragOver ? 'text-primary' : 'text-medium-emphasis'">
                        {{ isDragOver ? 'Release to upload and process' : 'Drag and drop an image or click to browse' }}
                      </div>

                      <v-divider class="my-3 mx-auto" style="max-width: 200px;" />

                      <div class="text-body-2 text-medium-emphasis mb-2">
                        <v-chip size="small" variant="outlined" class="mx-1">JPG</v-chip>
                        <v-chip size="small" variant="outlined" class="mx-1">PNG</v-chip>
                        <v-chip size="small" variant="outlined" class="mx-1">GIF</v-chip>
                      </div>

                      <div class="text-caption text-medium-emphasis">
                        Maximum file size: 10MB
                      </div>
                    </div>

                    <!-- Error message -->
                    <v-alert
                      v-if="hasError"
                      type="error"
                      variant="tonal"
                      class="mt-3"
                      dismissible
                      @click:close="clearError"
                    >
                      {{ errorMessage }}
                    </v-alert>
                  </div>
                </div>

                <!-- Hidden file input -->
                <input
                  ref="fileInput"
                  type="file"
                  accept="image/*"
                  style="display: none"
                  @change="handleFileSelect"
                />

                <!-- New image selected -->
                <div v-if="imageFile" class="mt-3 d-flex align-center">
                  <v-chip color="success" size="small" variant="outlined">
                    <v-icon start icon="mdi-check" />
                    {{ imageFile.name }} ({{ Math.round(imageFile.size / 1024) }}KB)
                  </v-chip>
                  <v-btn
                    icon="mdi-close"
                    size="small"
                    variant="text"
                    class="ms-2"
                    @click="removeImage"
                  />
                </div>
              </v-card-text>
            </v-card>
          </div>

          <!-- Individual Answer Inputs -->
          <v-card variant="outlined">
            <v-card-title class="text-h6">
              <v-icon class="mr-2">mdi-pencil</v-icon>
              Edit Answers
            </v-card-title>
            <v-card-text>
              <!-- Controls -->
              <div class="mb-4">
                <v-row align="center">
                  <v-col cols="12" md="6">
                    <v-text-field
                      :model-value="numberOfQuestions"
                      @update:model-value="updateNumberOfQuestions"
                      label="Number of Questions"
                      type="number"
                      min="1"
                      max="100"
                      variant="outlined"
                      density="compact"
                      hint="Maximum 100 questions"
                      persistent-hint
                    />
                  </v-col>
                  <v-col cols="12" md="6" class="d-flex gap-2 flex-wrap">
                    <v-btn
                      color="primary"
                      variant="outlined"
                      :prepend-icon="bulkDeleteMode ? 'mdi-close' : 'mdi-checkbox-multiple-marked'"
                      @click="toggleBulkMode"
                      size="small"
                    >
                      {{ bulkDeleteMode ? 'Cancel' : 'Bulk Edit' }}
                    </v-btn>

                    <template v-if="bulkDeleteMode">
                      <v-btn
                        color="info"
                        variant="outlined"
                        prepend-icon="mdi-select-all"
                        @click="selectAllAnswers"
                        size="small"
                      >
                        Select All
                      </v-btn>
                      <v-btn
                        color="error"
                        variant="outlined"
                        prepend-icon="mdi-delete"
                        @click="removeSelectedAnswers"
                        :disabled="selectedAnswers.size === 0"
                        size="small"
                      >
                        Remove ({{ selectedAnswers.size }})
                      </v-btn>
                    </template>

                    <v-btn
                      v-if="!bulkDeleteMode"
                      color="warning"
                      variant="outlined"
                      prepend-icon="mdi-delete-sweep"
                      @click="clearAllAnswers"
                      size="small"
                    >
                      Clear All
                    </v-btn>
                  </v-col>
                </v-row>
              </div>

              <!-- Answer Grid -->
              <div class="answer-grid">
                <v-row>
                  <v-col
                    v-for="questionNum in numberOfQuestions"
                    :key="questionNum"
                    cols="12"
                    sm="6"
                    md="4"
                    lg="3"
                  >
                    <v-text-field
                      v-model="individualAnswers[questionNum]"
                      :label="`Question ${questionNum}`"
                      variant="outlined"
                      density="compact"
                      placeholder="Enter answer"
                      clearable
                      @input="parseIndividualAnswers"
                    >
                      <template v-slot:prepend-inner>
                        <span class="question-number">{{ questionNum }}.</span>
                      </template>
                      <template v-slot:append>
                        <v-btn
                          v-if="individualAnswers[questionNum]"
                          icon="mdi-delete"
                          variant="text"
                          color="error"
                          size="small"
                          @click="removeAnswer(questionNum)"
                          class="delete-btn"
                        />
                      </template>
                    </v-text-field>
                  </v-col>
                </v-row>
              </div>

              <v-expansion-panels v-if="hasValidAnswers" class="mt-4">
                <v-expansion-panel title="Grading rules">
                  <v-expansion-panel-text>
                    <div class="text-body-2 text-medium-emphasis mb-4">
                      Accepted answers are additional answers with the same meaning. The grading note is applied literally by the AI grader.
                    </div>
                    <v-row v-for="questionNumber in ruleQuestions" :key="`rules-${questionNumber}`">
                      <v-col cols="12" md="5">
                        <v-text-field
                          v-model="acceptedAnswers[questionNumber]"
                          :label="`Q${questionNumber} accepted answers`"
                          variant="outlined"
                          density="compact"
                          placeholder="Comma-separated equivalents"
                          clearable
                          @input="parseIndividualAnswers"
                        />
                      </v-col>
                      <v-col cols="12" md="7">
                        <v-text-field
                          v-model="gradingNotes[questionNumber]"
                          :label="`Q${questionNumber} grading note`"
                          variant="outlined"
                          density="compact"
                          placeholder="e.g. Town only; Village is incorrect"
                          clearable
                          @input="parseIndividualAnswers"
                        />
                      </v-col>
                    </v-row>
                  </v-expansion-panel-text>
                </v-expansion-panel>
              </v-expansion-panels>

              <!-- Summary -->
              <div v-if="hasValidAnswers" class="mt-4">
                <v-divider class="mb-3" />
                <div class="d-flex align-center justify-space-between mb-2">
                  <div class="text-subtitle-2">Summary:</div>
                  <v-chip color="primary" size="small">
                    {{ Object.values(individualAnswers).filter(a => a && a.trim()).length }} answers provided
                  </v-chip>
                </div>

                <!-- Quick preview of filled answers -->
                <div class="filled-answers-preview">
                  <v-chip-group>
                    <v-chip
                      v-for="(answer, questionNum) in individualAnswers"
                      :key="questionNum"
                      v-show="answer && answer.trim()"
                      color="success"
                      variant="outlined"
                      size="small"
                    >
                      {{ questionNum }}. {{ answer }}
                    </v-chip>
                  </v-chip-group>
                </div>
              </div>

              <!-- Helpful Tips -->
              <v-alert type="info" variant="tonal" class="mt-4">
                <div class="text-subtitle-2 mb-2">Tips:</div>
                <ul class="text-body-2">
                  <li>Enter answers for multiple choice as: A, B, C, D</li>
                  <li>For True/False questions use: TRUE, FALSE</li>
                  <li>For fill-in-the-blank: Enter the exact answer expected</li>
                  <li>Leave blank for questions you don't want to include</li>
                </ul>
              </v-alert>
            </v-card-text>
          </v-card>
        </v-container>
      </v-card-text>

      <v-card-actions class="pa-4">
        <v-spacer />
        <v-btn
          variant="outlined"
          @click="closeDialog"
          :disabled="saving"
        >
          Cancel
        </v-btn>
        <v-btn
          color="primary"
          @click="saveAnswerKey"
          :loading="saving"
          :disabled="!canSave"
        >
          Save Changes
        </v-btn>
      </v-card-actions>
    </v-card>

    <!-- Full Image Dialog -->
    <FullImageDialog
      v-model="showFullImageDialog"
      :image-url="previewSrc"
      :title="selectedAnswerKey?.title || 'Answer Key'"
    />
  </v-dialog>
</template>

<style scoped>
.font-mono {
  font-family: var(--app-font-body, 'Plus Jakarta Sans', sans-serif);
}

.v-chip-group {
  max-height: 200px;
  overflow-y: auto;
}

.v-table {
  border: 1px solid rgba(var(--app-color-border-rgb), var(--app-color-border-alpha, 0.6));
  border-radius: 4px;
}

.text-truncate {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cursor-pointer {
  cursor: pointer;
}

.clickable-image {
  transition: transform 0.2s ease, opacity 0.2s ease;
  border-radius: 8px;
  overflow: hidden;
}

.image-hover {
  transform: scale(1.02);
  opacity: 0.9;
}

.answer-grid {
  max-height: 400px;
  overflow-y: auto;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 4px;
  padding: 12px;
  background-color: rgba(var(--v-theme-surface), 0.5);
}

.question-number {
  font-weight: 600;
  color: var(--app-color-primary-text);
  min-width: 20px;
}

.filled-answers-preview {
  max-height: 120px;
  overflow-y: auto;
  padding: 8px;
  background-color: rgba(var(--v-theme-surface-variant), 0.3);
  border-radius: 4px;
}

.gap-2 {
  gap: 8px;
}

.delete-btn {
  opacity: 0.7;
  transition: opacity 0.2s ease;
}

.delete-btn:hover {
  opacity: 1;
}

.pdf-preview {
  max-height: 400px;
  overflow: auto;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  background: rgb(var(--v-theme-surface));
}

.pdf-embed {
  width: 100%;
}

/* Dropzone Styles */
.dropzone {
  position: relative;
  min-height: 240px;
  border: 2px dashed rgba(var(--app-color-border-rgb), var(--app-color-border-alpha, 0.6));
  border-radius: 12px;
  background: rgba(var(--v-theme-surface), 0.8);
  cursor: pointer;
  transition: all 0.3s ease;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.dropzone::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: linear-gradient(45deg, transparent 49%, rgba(var(--v-theme-primary), 0.1) 51%);
  opacity: 0;
  transition: opacity 0.3s ease;
  z-index: 0;
}

.dropzone:hover {
  border-color: var(--app-color-primary-text);
  background: rgba(var(--v-theme-primary), 0.04);
}

.dropzone:hover::before {
  opacity: 1;
}

.dropzone.dragover {
  border-color: var(--app-color-primary-text);
  background: rgba(var(--v-theme-primary), 0.08);
  transform: scale(1.02);
  box-shadow: 0 8px 25px rgba(var(--v-theme-primary), 0.15);
}

.dropzone.dragover::before {
  opacity: 1;
}

.dropzone.error {
  border-color: rgb(var(--v-theme-error));
  background: rgba(var(--v-theme-error), 0.04);
}

.dropzone.processing {
  border-color: var(--app-color-primary-text);
  background: rgba(var(--v-theme-primary), 0.04);
  cursor: default;
}

.dropzone-content {
  text-align: center;
  padding: 24px;
  z-index: 1;
  position: relative;
  width: 100%;
}

.upload-icon-container {
  margin-bottom: 16px;
}

.upload-icon {
  transition: all 0.3s ease;
}

.processing-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.dropzone:hover .upload-icon {
  transform: scale(1.1);
}

.dropzone.dragover .upload-icon {
  transform: scale(1.2) rotate(10deg);
}

@media (max-width: 600px) {
  .dropzone {
    min-height: 200px;
  }

  .dropzone-content {
    padding: 16px;
  }

  .upload-icon {
    font-size: 48px !important;
  }
}
</style>
