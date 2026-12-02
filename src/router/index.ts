import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    alias:'/home',
    component: () => import('../views/home.vue')
  },
  {
    path: '/login',
    component: () => import('../views/login.vue')
  },
  {
    path: '/admin/create/new_User',
    component: () => import('../views/admin/admin-create-user.vue')
  },
  {
    path: '/absence-request',
    component: () => import('../views/absence-request.vue')
  },
];

const router = createRouter({
    history: createWebHistory(),
    routes,
});




export default router;