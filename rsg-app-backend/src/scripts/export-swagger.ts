import fs from 'fs';
import path from 'path';
import { swaggerSpec } from '../config/swagger';

async function main() {
  console.log('📄 Exporting OpenAPI / Swagger specification...');

  const jsonContent = JSON.stringify(swaggerSpec, null, 2);

  // Targets:
  // 1. Repo root docs/openapi.json (e.g., ../docs/openapi.json relative to rsg-app-backend)
  // 2. rsg-app-backend/docs/openapi.json
  const targetPaths = [
    path.resolve(__dirname, '../../../docs/openapi.json'),
    path.resolve(__dirname, '../../docs/openapi.json'),
  ];

  for (const targetPath of targetPaths) {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(targetPath, jsonContent, 'utf8');
    console.log(`✅ OpenAPI spec exported to: ${targetPath}`);
  }

  const paths = Object.keys(swaggerSpec.paths || {});
  let totalOps = 0;
  const tagsSet = new Set<string>();

  for (const p of paths) {
    const item = (swaggerSpec.paths as any)[p];
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      if (item[m]) {
        totalOps++;
        if (item[m].tags) {
          for (const t of item[m].tags) tagsSet.add(t);
        }
      }
    }
  }

  console.log(`📊 Total Paths: ${paths.length}`);
  console.log(`📊 Total Operations: ${totalOps}`);
  console.log(`🏷️  Tags: ${Array.from(tagsSet).join(', ')}`);
}

main().catch((err) => {
  console.error('❌ Failed to export OpenAPI spec:', err);
  process.exit(1);
});
