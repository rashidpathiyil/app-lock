<script setup lang="ts">
import { useFetch } from '#imports'

const { data } = await useFetch<{ secret: string }>('/api/data')
</script>

<template>
  <div>use-fetch:{{ data?.secret }}</div>
</template>
