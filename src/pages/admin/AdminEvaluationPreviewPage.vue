<script setup lang="ts">
import { useRoute } from 'vue-router'
import AdminEvaluationPage from './AdminEvaluationPage.vue'
import { createAdminEvaluationMock } from './data/adminEvaluationMock'

// 개발용 /dev/admin/evaluations 전용. 이 파일을 거쳐야 mock과 시나리오 쿼리가 동작한다.
const route = useRoute()
const scenarioValue = route.query.scenario
const scenario =
  scenarioValue === 'llm' ||
  scenarioValue === 'partial' ||
  scenarioValue === 'failed' ||
  scenarioValue === 'unmeasured' ||
  scenarioValue === 'nocost' ||
  scenarioValue === 'costup' ||
  scenarioValue === 'unpriced' ||
  scenarioValue === 'empty' ||
  scenarioValue === 'forbidden'
    ? scenarioValue
    : 'faq'
const { provider, listRooms } = createAdminEvaluationMock({ scenario })
</script>

<template>
  <AdminEvaluationPage :provider="provider" :list-rooms="listRooms" />
</template>
