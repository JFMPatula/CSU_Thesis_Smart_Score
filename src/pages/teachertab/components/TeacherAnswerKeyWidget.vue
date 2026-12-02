<script setup lang="ts">
import { ref, onMounted, computed, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { useAnswerKeysStore, type AnswerKey } from '@/stores/answerKeysData'
import EmptyAnswerKeys from './EmptyAnswerKeys.vue'
import CreateAnswerKeysDialog from '../dialogs/CreateAnswerKeysDialog.vue'
import EditAnswerKeysDialog from '../dialogs/EditAnswerKeysDialog.vue'
import DeleteAnswerKeyDialog from '../dialogs/DeleteAnswerKeyDialog.vue'
import ViewQrCodeDialog from '../dialogs/ViewQrCodeDialog.vue'
import ViewAnswerDialog from '../dialogs/ViewAnswerDialog.vue'
import { formatDate } from '@/pages/student/utils/helpers'
import { useToast } from 'vue-toastification'

const answerKeysStore = useAnswerKeysStore()
const { mobile } = useDisplay()
const toast = useToast()

// Dialogs state
const showCreateDialog = ref(false)
const showEditDialog = ref(false)
const showDeleteDialog = ref(false)
const showQrCodeDialog = ref(false)
const showViewAnswerDialog = ref(false)

// View mode state
const viewMode = ref<'table' | 'card'>('table')

// Table headers
const headers = [
  { title: 'Title', key: 'title', sortable: true },
  { title: 'Description', key: 'description', sortable: false },
  { title: 'Access Code', key: 'access_code', sortable: false },
  { title: 'Status', key: 'is_active', sortable: true },
  { title: 'Created At', key: 'created_at', sortable: true },
  { title: 'Actions', key: 'actions', sortable: false, align: 'center' as const }
]

// Search, filters and pagination
const search = ref('')
const statusFilter = ref<'all' | 'active' | 'inactive'>('all')
const itemsPerPage = ref(10)

// Computed properties
const loading = computed(() => answerKeysStore.loading)
const answerKeys = computed(() => answerKeysStore.answerKeys)
const hasAnyAnswerKeys = computed(() => answerKeys.value.length > 0)

const filteredAnswerKeys = computed(() => {
  const term = search.value.trim().toLowerCase()
  return answerKeys.value.filter((item) => {
    const matchesStatus =
      statusFilter.value === 'all' ||
      (statusFilter.value === 'active' ? item.is_active : !item.is_active)
    const matchesSearch =
      !term ||
      item.title?.toLowerCase().includes(term) ||
      item.description?.toLowerCase().includes(term) ||
      item.access_code?.toLowerCase().includes(term)
    return matchesStatus && matchesSearch
  })
})

// Functions
const handleCreateAnswerKey = () => {
  showCreateDialog.value = true
}

const handleEditAnswerKey = (answerKey: AnswerKey) => {
  answerKeysStore.setSelectedAnswerKey(answerKey)
  showEditDialog.value = true
}

const handleDeleteAnswerKey = (answerKey: AnswerKey) => {
  answerKeysStore.setSelectedAnswerKey(answerKey)
  showDeleteDialog.value = true
}

const handleViewQRCode = (answerKey: AnswerKey) => {
  answerKeysStore.setSelectedAnswerKey(answerKey)
  showQrCodeDialog.value = true
}

const handleViewAnswer = (answerKey: AnswerKey) => {
  answerKeysStore.setSelectedAnswerKey(answerKey)
  showViewAnswerDialog.value = true
}

const toggleAnswerKeyStatus = async (answerKey: AnswerKey) => {
  await answerKeysStore.toggleAnswerKeyStatus(answerKey.id!, !answerKey.is_active)
}

const copyAccessCode = async (answerKey: AnswerKey) => {
  if (!answerKey.access_code) return
  try {
    await navigator.clipboard.writeText(answerKey.access_code)
    toast.success('Access code copied - share it with your students')
  } catch (error) {
    console.error('Error copying access code:', error)
    toast.error('Could not copy the access code')
  }
}

const getAnswerImageUrl = (answerKey: AnswerKey): string | null => {
  const path = answerKey.answer_images
  if (!path) return null
  // PDFs can't render in an <img> thumbnail.
  if (path.toLowerCase().endsWith('.pdf') || path.toLowerCase().includes('.pdf?')) return null
  return answerKeysStore.generateAnswerImageUrl(path)
}

const getStatusColor = (isActive: boolean) => {
  return isActive ? 'success' : 'error'
}

const getStatusText = (isActive: boolean) => {
  return isActive ? 'Active' : 'Inactive'
}

const clearFilters = () => {
  search.value = ''
  statusFilter.value = 'all'
}

// Auto toggle view mode based on screen size
watch(mobile, (isMobile) => {
  viewMode.value = isMobile ? 'card' : 'table'
}, { immediate: true })

// Lifecycle
onMounted(() => {
  answerKeysStore.fetchAnswerKeys()
})
</script>

<template>
  <v-container fluid class="pa-6">
    <v-card>
      <v-card-title class="text-h5 font-weight-bold d-flex align-center justify-space-between pa-5">
        <div>
          <v-icon class="mr-2" color="primary">mdi-key</v-icon>
          Answer Key Management
        </div>
        <v-btn
          color="primary"
          @click="handleCreateAnswerKey"
          prepend-icon="mdi-plus"
        >
          Create Answer Key
        </v-btn>
      </v-card-title>

      <v-card-text>
        <div class="text-subtitle-1 mb-4">
          Manage answer keys for your quizzes
        </div>

        <!-- Search and filters -->
        <div class="answer-key-toolbar mb-4">
          <v-text-field
            v-model="search"
            label="Search answer keys..."
            prepend-inner-icon="mdi-magnify"
            variant="outlined"
            density="compact"
            clearable
            hide-details
            class="answer-key-toolbar__search"
          />

          <v-chip-group
            v-model="statusFilter"
            mandatory
            class="answer-key-toolbar__filters"
          >
            <v-chip value="all" size="small" variant="outlined">All</v-chip>
            <v-chip value="active" size="small" variant="outlined">Active</v-chip>
            <v-chip value="inactive" size="small" variant="outlined">Inactive</v-chip>
          </v-chip-group>

          <div class="answer-key-toolbar__actions">
            <!-- View Mode Toggle -->
            <v-btn-toggle
              v-model="viewMode"
              mandatory
              variant="outlined"
              density="compact"
            >
              <v-btn
                value="table"
                icon="mdi-table"
                size="small"
                :disabled="mobile"
              />
              <v-btn
                value="card"
                icon="mdi-card-multiple"
                size="small"
              />
            </v-btn-toggle>

            <v-btn
              variant="outlined"
              @click="answerKeysStore.fetchAnswerKeys()"
              prepend-icon="mdi-refresh"
              :loading="loading"
            >
              Refresh
            </v-btn>
          </div>
        </div>

        <!-- Table View -->
        <v-data-table
          v-if="viewMode === 'table'"
          :headers="headers"
          :items="filteredAnswerKeys"
          :loading="loading"
          :items-per-page="itemsPerPage"
          density="compact"
          class="elevation-1"
        >
          <template v-slot:item.title="{ item }">
            <div class="d-flex align-center ga-3">
              <v-avatar size="40" rounded color="grey-lighten-4" class="flex-shrink-0">
                <v-img v-if="getAnswerImageUrl(item)" :src="getAnswerImageUrl(item) || undefined" cover>
                  <template v-slot:error>
                    <v-icon size="20" color="grey-darken-1">mdi-file-image-outline</v-icon>
                  </template>
                </v-img>
                <v-icon v-else size="20" color="grey-darken-1">mdi-file-image-outline</v-icon>
              </v-avatar>
              <div class="font-weight-medium text-truncate">{{ item.title }}</div>
            </div>
          </template>

          <template v-slot:item.description="{ item }">
            <div class="text-truncate" style="max-width: 200px;">
              {{ item.description || 'No description' }}
            </div>
          </template>

          <template v-slot:item.access_code="{ item }">
            <div class="d-flex align-center">
              <span class="font-weight-medium">{{ item.access_code || 'Not set' }}</span>
              <v-tooltip v-if="item.access_code" text="Copy access code">
                <template v-slot:activator="{ props }">
                  <v-btn
                    v-bind="props"
                    icon="mdi-content-copy"
                    size="x-small"
                    variant="text"
                    @click.stop="copyAccessCode(item)"
                  />
                </template>
              </v-tooltip>
            </div>
          </template>

          <template v-slot:item.is_active="{ item }">
            <v-tooltip :text="item.is_active ? 'Click to deactivate' : 'Click to activate'">
              <template v-slot:activator="{ props }">
                <v-chip
                  v-bind="props"
                  :color="getStatusColor(item.is_active)"
                  size="small"
                  variant="flat"
                  class="status-chip"
                  @click="toggleAnswerKeyStatus(item)"
                >
                  {{ getStatusText(item.is_active) }}
                </v-chip>
              </template>
            </v-tooltip>
          </template>

          <template v-slot:item.created_at="{ item }">
            <div class="text-body-2">
              {{ formatDate(item.created_at) }}
            </div>
          </template>

          <template v-slot:item.actions="{ item }">
            <div class="d-flex justify-center align-center ga-1">
              <v-tooltip text="View & Edit Answers">
                <template v-slot:activator="{ props }">
                  <v-btn
                    v-bind="props"
                    icon="mdi-eye"
                    size="small"
                    variant="text"
                    color="info"
                    @click="handleViewAnswer(item)"
                  />
                </template>
              </v-tooltip>

              <v-tooltip text="Edit">
                <template v-slot:activator="{ props }">
                  <v-btn
                    v-bind="props"
                    icon="mdi-pencil"
                    size="small"
                    variant="text"
                    color="primary"
                    @click="handleEditAnswerKey(item)"
                  />
                </template>
              </v-tooltip>

              <v-menu location="bottom end">
                <template v-slot:activator="{ props }">
                  <v-tooltip text="More actions">
                    <template v-slot:activator="{ props: tooltipProps }">
                      <v-btn
                        v-bind="{ ...props, ...tooltipProps }"
                        icon="mdi-dots-vertical"
                        size="small"
                        variant="text"
                        color="medium-emphasis"
                      />
                    </template>
                  </v-tooltip>
                </template>
                <v-list density="compact">
                  <v-list-item
                    prepend-icon="mdi-content-copy"
                    title="Copy access code"
                    :disabled="!item.access_code"
                    @click="copyAccessCode(item)"
                  />
                  <v-list-item
                    prepend-icon="mdi-qrcode"
                    title="View QR Code"
                    @click="handleViewQRCode(item)"
                  />
                  <v-list-item
                    :prepend-icon="item.is_active ? 'mdi-pause' : 'mdi-play'"
                    :title="item.is_active ? 'Deactivate' : 'Activate'"
                    @click="toggleAnswerKeyStatus(item)"
                  />
                  <v-divider class="my-1" />
                  <v-list-item
                    prepend-icon="mdi-delete"
                    title="Delete"
                    base-color="error"
                    @click="handleDeleteAnswerKey(item)"
                  />
                </v-list>
              </v-menu>
            </div>
          </template>

          <template v-slot:no-data>
            <EmptyAnswerKeys
              :title="hasAnyAnswerKeys ? 'No matching answer keys' : undefined"
              :subtitle="hasAnyAnswerKeys ? 'Try adjusting your search or status filter.' : undefined"
              :action-label="hasAnyAnswerKeys ? 'Clear filters' : undefined"
              @action="hasAnyAnswerKeys ? clearFilters() : handleCreateAnswerKey()"
            />
          </template>
        </v-data-table>

        <!-- Card View -->
        <div v-else-if="viewMode === 'card'">
          <v-progress-linear v-if="loading" indeterminate class="mb-4" />

          <EmptyAnswerKeys
            v-if="!loading && filteredAnswerKeys.length === 0"
            :title="hasAnyAnswerKeys ? 'No matching answer keys' : undefined"
            :subtitle="hasAnyAnswerKeys ? 'Try adjusting your search or status filter.' : undefined"
            :action-label="hasAnyAnswerKeys ? 'Clear filters' : undefined"
            @action="hasAnyAnswerKeys ? clearFilters() : handleCreateAnswerKey()"
          />

          <v-row v-else>
            <v-col
              v-for="item in filteredAnswerKeys"
              :key="item.id"
              cols="12"
              sm="6"
              md="4"
              lg="3"
            >
              <v-card class="answer-key-card" elevation="2">
                <v-card-title class="text-h6 pb-2">
                  <div class="d-flex align-center justify-space-between ga-2">
                    <div
                      class="d-flex align-center ga-2 min-w-0 cursor-pointer"
                      title="View & edit answers"
                      @click="handleViewAnswer(item)"
                    >
                      <v-avatar size="36" rounded color="grey-lighten-4" class="flex-shrink-0">
                        <v-img v-if="getAnswerImageUrl(item)" :src="getAnswerImageUrl(item) || undefined" cover>
                          <template v-slot:error>
                            <v-icon size="18" color="grey-darken-1">mdi-file-image-outline</v-icon>
                          </template>
                        </v-img>
                        <v-icon v-else size="18" color="grey-darken-1">mdi-file-image-outline</v-icon>
                      </v-avatar>
                      <span class="text-truncate">{{ item.title }}</span>
                    </div>
                    <v-tooltip :text="item.is_active ? 'Click to deactivate' : 'Click to activate'">
                      <template v-slot:activator="{ props }">
                        <v-chip
                          v-bind="props"
                          :color="getStatusColor(item.is_active)"
                          size="small"
                          variant="flat"
                          class="status-chip"
                          @click.stop="toggleAnswerKeyStatus(item)"
                        >
                          {{ getStatusText(item.is_active) }}
                        </v-chip>
                      </template>
                    </v-tooltip>
                  </div>
                </v-card-title>

                <v-card-subtitle class="pb-2">
                  {{ formatDate(item.created_at) }}
                </v-card-subtitle>

                <v-card-text class="pt-0">
                  <p class="text-body-2 text-medium-emphasis">
                    {{ item.description || 'No description provided' }}
                  </p>
                  <div v-if="item.access_code" class="d-flex align-center text-body-2">
                    <span class="mr-2">Access code: <strong>{{ item.access_code }}</strong></span>
                    <v-btn
                      icon="mdi-content-copy"
                      size="x-small"
                      variant="text"
                      @click.stop="copyAccessCode(item)"
                    />
                  </div>
                </v-card-text>

                <v-card-actions class="pt-0">
                  <div class="d-flex align-center justify-center ga-1 w-100">
                    <v-tooltip text="View & Edit Answers">
                      <template v-slot:activator="{ props }">
                        <v-btn
                          v-bind="props"
                          icon="mdi-eye"
                          size="small"
                          variant="tonal"
                          color="info"
                          @click="handleViewAnswer(item)"
                        />
                      </template>
                    </v-tooltip>

                    <v-tooltip text="Edit">
                      <template v-slot:activator="{ props }">
                        <v-btn
                          v-bind="props"
                          icon="mdi-pencil"
                          size="small"
                          variant="tonal"
                          color="primary"
                          @click="handleEditAnswerKey(item)"
                        />
                      </template>
                    </v-tooltip>

                    <v-menu location="top end">
                      <template v-slot:activator="{ props }">
                        <v-tooltip text="More actions">
                          <template v-slot:activator="{ props: tooltipProps }">
                            <v-btn
                              v-bind="{ ...props, ...tooltipProps }"
                              icon="mdi-dots-vertical"
                              size="small"
                              variant="tonal"
                              color="medium-emphasis"
                            />
                          </template>
                        </v-tooltip>
                      </template>
                      <v-list density="compact">
                        <v-list-item
                          prepend-icon="mdi-content-copy"
                          title="Copy access code"
                          :disabled="!item.access_code"
                          @click="copyAccessCode(item)"
                        />
                        <v-list-item
                          prepend-icon="mdi-qrcode"
                          title="View QR Code"
                          @click="handleViewQRCode(item)"
                        />
                        <v-list-item
                          :prepend-icon="item.is_active ? 'mdi-pause' : 'mdi-play'"
                          :title="item.is_active ? 'Deactivate' : 'Activate'"
                          @click="toggleAnswerKeyStatus(item)"
                        />
                        <v-divider class="my-1" />
                        <v-list-item
                          prepend-icon="mdi-delete"
                          title="Delete"
                          base-color="error"
                          @click="handleDeleteAnswerKey(item)"
                        />
                      </v-list>
                    </v-menu>
                  </div>
                </v-card-actions>
              </v-card>
            </v-col>
          </v-row>
        </div>
      </v-card-text>
    </v-card>

    <!-- Dialogs -->
    <CreateAnswerKeysDialog
      v-model="showCreateDialog"
    />

    <EditAnswerKeysDialog
      v-model="showEditDialog"
    />

    <DeleteAnswerKeyDialog
      v-model="showDeleteDialog"
    />

    <ViewQrCodeDialog
      v-model="showQrCodeDialog"
    />

    <ViewAnswerDialog
      v-model="showViewAnswerDialog"
    />
  </v-container>
</template>

<style scoped>
.v-data-table {
  border-radius: 8px;
}

.text-truncate {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.v-chip {
  font-weight: 500;
}

.status-chip {
  cursor: pointer;
}

.v-btn {
  transition: all 0.2s ease;
}

.v-btn:hover {
  transform: translateY(-1px);
}

.min-w-0 {
  min-width: 0;
}

.cursor-pointer {
  cursor: pointer;
}

.answer-key-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.answer-key-toolbar__search {
  flex: 1 1 240px;
  max-width: 360px;
}

.answer-key-toolbar__filters {
  flex-shrink: 0;
}

.answer-key-toolbar__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.answer-key-card {
  height: 100%;
  transition: all 0.3s ease;
}

.answer-key-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.12) !important;
}

.answer-key-card .v-card-title {
  line-height: 1.2;
  word-break: break-word;
}

.answer-key-card .v-card-text p {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 60px;
}

.v-btn-toggle {
  border-radius: 6px;
}
</style>
