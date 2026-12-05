import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

// base relativ, ca build-ul să meargă și pe GitHub Pages într-un subfolder.
// HTTPS=1 → certificat local auto-semnat: senzorii telefonului merg doar pe HTTPS.
export default defineConfig({
  base: './',
  plugins: process.env.HTTPS ? [basicSsl()] : [],
});
