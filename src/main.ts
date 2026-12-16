import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { createAuth0 } from '@auth0/auth0-vue';
import App from './App.vue';
import router from './router';
import { startMonitoring } from './monitoring';
import './assets/styles/main.css';
import '@fontsource/bebas-neue/400.css';
import '@fontsource-variable/montserrat/wght.css';

const app = createApp(App);
const pinia = createPinia();

app.use(pinia);
app.use(router);
app.use(
  createAuth0({
    domain: import.meta.env.VITE_AUTH0_DOMAIN,
    clientId: import.meta.env.VITE_AUTH0_CLIENT_ID,
    authorizationParams: {
      redirect_uri: window.location.origin,
    },
    // Survive a refresh (and third-party cookie blocking), so fetching the ID
    // token for function calls doesn't bounce the user to login.
    cacheLocation: 'localstorage',
    useRefreshTokens: true,
  })
);

app.mount('#app');
startMonitoring(app, router);
