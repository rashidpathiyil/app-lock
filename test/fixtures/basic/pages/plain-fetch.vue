<script setup lang="ts">
import { useAsyncData } from '#imports'

const { data, error } = await useAsyncData('plain-fetch', () => $fetch<{ secret: string }>('/api/data'))
</script>

<template>
  <div>plain-fetch:{{ data?.secret }}:{{ error?.statusCode }}</div>
</template>
