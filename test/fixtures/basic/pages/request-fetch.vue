<script setup lang="ts">
import { useAsyncData, useRequestFetch } from '#imports'

const requestFetch = useRequestFetch()
const { data } = await useAsyncData('request-fetch', () => requestFetch<{ secret: string }>('/api/data'))
</script>

<template>
  <div>request-fetch:{{ data?.secret }}</div>
</template>
