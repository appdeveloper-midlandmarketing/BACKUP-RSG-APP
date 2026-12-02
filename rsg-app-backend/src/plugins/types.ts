import { Router } from 'express';

export interface BackendPluginRoute {
  path: string;
  router: Router;
}

export interface BackendPlugin {
  name: string;
  enabled: boolean;
  routes?: BackendPluginRoute;
  initDb?: () => Promise<void>;
  initJobs?: () => void | Promise<void>;
}
