import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          post: ['postprocessing'],
          motion: ['lenis', 'gsap'],
        },
      },
    },
  },
});
