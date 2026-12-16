import { onBeforeUnmount, onMounted, ref } from 'vue';

export function useReducedMotion() {
  const query =
    typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reducedMotion = ref<boolean>(query?.matches ?? false);

  const onChange = (event: MediaQueryListEvent) => {
    reducedMotion.value = event.matches;
  };

  onMounted(() => {
    query?.addEventListener('change', onChange);
  });

  onBeforeUnmount(() => {
    query?.removeEventListener('change', onChange);
  });

  return { reducedMotion };
}
