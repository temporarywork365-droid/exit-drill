import {defineConfig} from 'vite';

export default defineConfig({
  base: './',
  build: {modulePreload:false, license:{fileName:'THIRD-PARTY-NOTICES.md'}},
});
