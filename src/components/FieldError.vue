<script setup lang="ts">
defineProps<{
  id: string
  message: string
}>()
</script>

<template>
  <!-- Le <p> reste toujours dans la page : la cible de aria-describedby existe en permanence -->
  <p :id="id">
    <!-- L'erreur est signalée par une icône et le mot « Erreur », pas seulement par la couleur -->
    <span v-if="message" class="mt-2 flex items-start gap-2 font-semibold text-red-900">
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
        class="mt-0.5 size-5 shrink-0"
      >
        <path d="M12 3 2 21h20L12 3Z" />
        <path d="M12 10v4" />
        <path d="M12 17.5v.01" />
      </svg>
      <span><span class="font-bold">Erreur : </span>{{ message }}</span>
    </span>
  </p>
</template>
