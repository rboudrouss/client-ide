<script setup>
import { ref } from 'vue';

const count = ref(0);
</script>

<template>
  <main>
    <h1>Hello from Vue</h1>
    <button @click="count++">Clicked {{ count }} times</button>
  </main>
</template>

<style scoped>
h1 {
  color: seagreen;
}
</style>
