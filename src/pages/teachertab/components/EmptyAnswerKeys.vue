<script setup lang="ts">
withDefaults(
  defineProps<{
    title?: string
    subtitle?: string
    actionLabel?: string
  }>(),
  {
    title: 'No Answer Keys Found',
    subtitle: 'Create your first answer key to get started',
    actionLabel: 'Create Answer Key',
  }
)

const emit = defineEmits<{ (e: 'action'): void }>()
</script>

<template>
  <div class="text-center pa-6">
    <v-icon size="48" color="grey-lighten-2" class="mb-2">mdi-key-outline</v-icon>
    <div class="text-h6 mb-2">{{ title }}</div>
    <div class="text-body-2 text-medium-emphasis mb-4">{{ subtitle }}</div>
    <v-btn color="primary" @click="emit('action')">{{ actionLabel }}</v-btn>
  </div>
</template>
