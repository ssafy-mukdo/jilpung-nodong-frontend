<script setup lang="ts">
import BrandSignature from '@/components/common/BrandSignature.vue'
</script>
<template>
  <main class="home">
    <BrandSignature heading />
  </main>
</template>
<style scoped lang="scss">
.home {
  min-height: 100dvh;
  display: grid;
  place-items: center;
  background: var(--brand-navy);
}
</style>
