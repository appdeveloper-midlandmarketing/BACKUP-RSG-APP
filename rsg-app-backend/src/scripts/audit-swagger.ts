import fs from 'fs';
import path from 'path';

const openapiPath = path.resolve(__dirname, '../../../docs/openapi.json');
const spec = JSON.parse(fs.readFileSync(openapiPath, 'utf8'));

interface Gap {
  path: string;
  method: string;
  tags?: string[];
  summary?: string;
  issues: string[];
}

const gaps: Gap[] = [];
let totalOps = 0;

for (const [pathKey, pathItem] of Object.entries(spec.paths || {})) {
  for (const [method, op] of Object.entries(pathItem as any)) {
    if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
    totalOps++;
    const issues: string[] = [];
    const operation = op as any;

    if (!operation.tags || operation.tags.length === 0) issues.push('missing tags');
    if (!operation.summary) issues.push('missing summary');

    // Check requestBody
    if (operation.requestBody) {
      const content = operation.requestBody.content;
      if (!content) {
        issues.push('requestBody missing content');
      } else {
        for (const [mediaType, mediaObj] of Object.entries(content as any)) {
          const m = mediaObj as any;
          const hasExample =
            m.example !== undefined ||
            (m.examples && Object.keys(m.examples).length > 0) ||
            (m.schema && (m.schema.example !== undefined || (m.schema.properties && Object.values(m.schema.properties).some((p: any) => p.example !== undefined))));
          if (!hasExample) issues.push(`requestBody ${mediaType} missing example`);
        }
      }
    }

    // Check responses
    if (!operation.responses) {
      issues.push('missing responses');
    } else {
      const resCodes = Object.keys(operation.responses);
      const successCode = resCodes.find((c) => c.startsWith('2'));
      if (!successCode) issues.push('missing 2xx response');
      else {
        const successRes = operation.responses[successCode];
        const content = successRes.content;
        if (content && content['application/json']) {
          const schema = content['application/json'].schema;
          const hasExample =
            content['application/json'].example !== undefined ||
            (schema && (schema.example !== undefined || (schema.properties && Object.values(schema.properties).some((p: any) => p.example !== undefined))));
          if (!hasExample) {
            issues.push(`response ${successCode} missing response example`);
          }
        }
      }

      // Public routes that don't need Bearer token
      const isPublic = [
        '/health',
        '/auth/login',
        '/auth/refresh',
        '/auth/forgot-password',
        '/auth/reset-password',
        '/auth/face-login',
        '/client/auth/login',
        '/client/auth/refresh',
        '/client/auth/forgot-password',
        '/client/auth/reset-password',
      ].includes(pathKey);

      if (!isPublic && (!operation.security || operation.security.length === 0)) {
        issues.push('missing security (bearerAuth)');
      }

      if (['post', 'put', 'patch'].includes(method) && !resCodes.includes('400')) {
        issues.push('missing 400 error response');
      }
      if (!isPublic && !resCodes.includes('401')) {
        issues.push('missing 401 error response');
      }
      if (!resCodes.includes('500')) {
        issues.push('missing 500 error response');
      }
    }

    if (issues.length > 0) {
      gaps.push({
        path: pathKey,
        method: method.toUpperCase(),
        tags: operation.tags,
        summary: operation.summary,
        issues,
      });
    }
  }
}

console.log(`Total operations checked: ${totalOps}`);
console.log(`Operations with gaps: ${gaps.length}`);
for (const g of gaps) {
  console.log(`${g.method} ${g.path} [${(g.tags || []).join(',')}]: ${g.issues.join('; ')}`);
}
