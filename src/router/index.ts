import { watch } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import { useAuth0 } from '@auth0/auth0-vue';

const DashboardHome = () => import('@/pages/DashboardHome.vue');
const ReportsPage = () => import('@/pages/ReportsPage.vue');
const SubmissionsPage = () => import('@/pages/SubmissionsPage.vue');
const AnalyticsPage = () => import('@/pages/AnalyticsPage.vue');
const SupportPage = () => import('@/pages/SupportPage.vue');
const BillingPage = () => import('@/pages/BillingPage.vue');
const GivingPage = () => import('@/pages/GivingPage.vue');
const MessagesPage = () => import('@/pages/MessagesPage.vue');
const HelpPage = () => import('@/pages/HelpPage.vue');
const NotFound = () => import('@/pages/NotFound.vue');

const routes = [
  { path: '/', name: 'Dashboard', component: DashboardHome },
  { path: '/messages', name: 'Messages', component: MessagesPage },
  { path: '/reports', name: 'Reports', component: ReportsPage },
  { path: '/submissions', name: 'Submissions', component: SubmissionsPage },
  { path: '/giving', name: 'Giving', component: GivingPage },
  { path: '/analytics', name: 'Analytics', component: AnalyticsPage },
  { path: '/support', name: 'Support', component: SupportPage },
  { path: '/billing', name: 'Billing', component: BillingPage },
  { path: '/help', name: 'Help', component: HelpPage },
  { path: '/:pathMatch(.*)*', name: 'NotFound', component: NotFound },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.beforeEach(async (to) => {
  const { isAuthenticated, isLoading, loginWithRedirect } = useAuth0();

  if (isLoading.value) {
    await new Promise<void>((resolve) => {
      const stop = watch(isLoading, (loading) => {
        if (!loading) {
          stop();
          resolve();
        }
      });
    });
  }

  if (!isAuthenticated.value && to.name !== 'NotFound') {
    await loginWithRedirect({
      appState: { targetUrl: to.fullPath },
    });
    return false;
  }
});

export default router;
