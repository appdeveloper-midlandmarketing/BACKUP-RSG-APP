# RSG Plugin System Guide: How to Add, Toggle, or Remove a Plugin

The Region Security Guarding (RSG) platform features an isolated, modular plugin architecture across all three applications:
- **Backend API (`rsg-app-backend`)**
- **Web Portal (`rsg-app-frontend-web`)**
- **Mobile Guard App (`rsg-app-frontend-mobile`)**

---

## Architecture Overview & Core Rules

1. **Self-Contained Folders**: Each plugin lives exclusively inside its own directory (`src/plugins/<name>`). All pages, components, routes, database migrations, and jobs stay within that folder.
2. **Single Integration Point**: The main application connects to plugins in only **one file**: `src/plugins/plugin.list.ts`.
3. **Zero Impact on Phase 1**: Removing a plugin folder and removing its single line from `plugin.list.ts` will never break the app or affect core code.
4. **Independent Toggle**: Each plugin has an `enabled: true | false` flag. If turned off, its routes, database migrations, background jobs, screens, and sidebar items are not loaded.

---

## 1. How to Toggle a Plugin ON or OFF

Every app contains a `plugin.list.ts` file. To turn a plugin on or off without deleting any code:

### Backend (`rsg-app-backend/src/plugins/plugin.list.ts`):
```typescript
import { helloPlugin } from './hello';

export const plugins: BackendPlugin[] = [
  { ...helloPlugin, enabled: false }, // Set to false to turn OFF, true to turn ON
];
```
*When `enabled: false`: The plugin's API routes are not mounted, database setup is skipped, and background cron jobs do not start.*

### Web Portal (`rsg-app-frontend-web/src/plugins/plugin.list.ts`):
```typescript
import { helloPlugin } from './hello';

export const plugins: WebPlugin[] = [
  { ...helloPlugin, enabled: false }, // Set to false to turn OFF, true to turn ON
];
```
*When `enabled: false`: The plugin's navigation item disappears from the sidebar, and its routes are not registered.*

### Mobile Guard App (`rsg-app-frontend-mobile/src/plugins/plugin.list.ts`):
```typescript
import { helloPlugin } from './hello';

export const plugins: MobilePlugin[] = [
  { ...helloPlugin, enabled: false }, // Set to false to turn OFF, true to turn ON
];
```
*When `enabled: false`: The plugin's button disappears from the More screen, and its screens are not mounted in navigation.*

---

## 2. How to Add a New Feature Plugin

### Step A: Backend Plugin
1. Create a folder: `rsg-app-backend/src/plugins/<feature-name>/`.
2. Inside it, create `index.ts` exporting an object of type `BackendPlugin`:
   ```typescript
   import { Router } from 'express';
   import { BackendPlugin } from '../types';

   const router = Router();

   // Define API routes with Swagger @openapi comments
   router.get('/', (req, res) => {
     res.json({ success: true, message: 'Feature works' });
   });

   export const myFeaturePlugin: BackendPlugin = {
     name: 'my-feature',
     enabled: true,
     routes: {
       path: '/api/my-feature',
       router,
     },
     initDb: async () => {
       // Optional: run isolated table migrations
     },
     initJobs: () => {
       // Optional: register node-cron background jobs
     },
   };

   export default myFeaturePlugin;
   ```
3. Register it in `rsg-app-backend/src/plugins/plugin.list.ts`:
   ```typescript
   import { myFeaturePlugin } from './my-feature';

   export const plugins: BackendPlugin[] = [
     myFeaturePlugin,
   ];
   ```

---

### Step B: Web Portal Plugin
1. Create a folder: `rsg-app-frontend-web/src/plugins/<feature-name>/`.
2. Create your page component (e.g., `MyFeaturePage.tsx`) using the RSG theme variables (`var(--color-bg)`, `var(--color-surface)`, `var(--color-primary)`, `var(--color-text)`).
3. Create `index.tsx` exporting a `WebPlugin`:
   ```typescript
   import React from 'react';
   import { ShieldAlert } from 'lucide-react';
   import type { WebPlugin } from '../types';
   import { MyFeaturePage } from './MyFeaturePage';

   export const myFeaturePlugin: WebPlugin = {
     name: 'my-feature',
     enabled: true,
     navItem: {
       key: 'my-feature',
       to: '/my-feature',
       label: 'My Feature',
       icon: <ShieldAlert size={20} />,
       // Optional: children: [{ to: '/my-feature/sub', label: 'Sub Item' }]
     },
     routes: [
       {
         path: 'my-feature',
         element: <MyFeaturePage />,
       },
     ],
   };

   export default myFeaturePlugin;
   ```
4. Register it in `rsg-app-frontend-web/src/plugins/plugin.list.ts`:
   ```typescript
   import type { WebPlugin } from './types';
   import { myFeaturePlugin } from './my-feature';

   export const plugins: WebPlugin[] = [
     myFeaturePlugin,
   ];
   ```

---

### Step C: Mobile Guard App Plugin
1. Create a folder: `rsg-app-frontend-mobile/src/plugins/<feature-name>/`.
2. Create your screen component (e.g., `MyFeatureScreen.tsx`) using RSG mobile theme tokens (`theme.colors.background`, `theme.colors.primary`, `theme.colors.surface`, etc.).
3. Create `index.ts` exporting a `MobilePlugin`:
   ```typescript
   import type { MobilePlugin } from '../types';
   import { MyFeatureScreen } from './MyFeatureScreen';

   export const myFeaturePlugin: MobilePlugin = {
     name: 'my-feature',
     enabled: true,
     screens: [
       {
         name: 'MyFeatureScreen',
         component: MyFeatureScreen,
       },
     ],
     buttons: [
       {
         id: 'my-feature-btn',
         title: 'My Feature',
         subtitle: 'Action description',
         iconName: 'shield-alert-outline',
         screenName: 'MyFeatureScreen',
       },
     ],
   };

   export default myFeaturePlugin;
   ```
4. Register it in `rsg-app-frontend-mobile/src/plugins/plugin.list.ts`:
   ```typescript
   import type { MobilePlugin } from './types';
   import { myFeaturePlugin } from './my-feature';

   export const plugins: MobilePlugin[] = [
     myFeaturePlugin,
   ];
   ```

---

## 3. How to Permanently Remove a Plugin (e.g. "hello")

To delete the example "hello" plugin (or any future plugin):

### Step 1: Remove from Backend
1. In `rsg-app-backend/src/plugins/plugin.list.ts`:
   - Remove the import: `import { helloPlugin } from './hello';`
   - Remove `helloPlugin` from the `plugins` array (leave `export const plugins: BackendPlugin[] = [];`).
2. Delete the folder: `rsg-app-backend/src/plugins/hello/`.

### Step 2: Remove from Web Portal
1. In `rsg-app-frontend-web/src/plugins/plugin.list.ts`:
   - Remove the import: `import { helloPlugin } from './hello';`
   - Remove `helloPlugin` from the `plugins` array (leave `export const plugins: WebPlugin[] = [];`).
2. Delete the folder: `rsg-app-frontend-web/src/plugins/hello/`.

### Step 3: Remove from Mobile
1. In `rsg-app-frontend-mobile/src/plugins/plugin.list.ts`:
   - Remove the import: `import { helloPlugin } from './hello';`
   - Remove `helloPlugin` from the `plugins` array (leave `export const plugins: MobilePlugin[] = [];`).
2. Delete the folder: `rsg-app-frontend-mobile/src/plugins/hello/`.
