<script setup lang="ts">
import { useRoute } from 'vue-router'
import AdminPage from './AdminPage.vue'
import { createAdminMetricsMock } from './data/adminMetricsMock'

// 개발용 /dev/admin 전용. 이 파일을 거쳐야 mock과 시나리오 쿼리가 동작한다.
const route = useRoute()
const scenarioValue = route.query.scenario ?? route.query.mockError
const scenario =
  scenarioValue === 'error' ||
  scenarioValue === 'empty' ||
  scenarioValue === 'null' ||
  scenarioValue === 'loading'
    ? scenarioValue
    : 'default'
const provider = createAdminMetricsMock({ scenario })
</script>

<template>
  <AdminPage :provider="provider" />
</template>
