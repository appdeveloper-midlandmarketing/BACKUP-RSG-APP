# RSG Test Chatbot implementation guide

## Use the assistant in the two web portals

Run `powershell -ExecutionPolicy Bypass -File .\start-all.ps1` from the workspace root. Sign in to Admin Management at `http://localhost:5173` and open **AI Chatbot**, or sign in to Client Management at `http://localhost:5174` and open **RSG AI Assistant**. Try **Today’s attendance** or **Patrol scans this week**. Both assistants read records within the signed-in account's scope. Staff manage employees from the Employees page. The guard app has no chatbot.

The first question that needs the model may take longer while Ollama loads it. The management portal keeps the model loaded for 30 minutes after use.

The main launcher starts only Ollama from the test Compose project. Starting the test stack below separately creates an isolated fixture database and exposes two test portals.

## Start the test stack

From the workspace root in PowerShell, run:

```powershell
.\test-chatbot\start.ps1
node test-chatbot/smoke.mjs --model
```

The first command builds the test API and both portals, starts a separate MySQL database and downloads Qwen3. The second creates or refreshes synthetic fixtures in the isolated database and runs the smoke suite. Docker Compose uses the project name `rsg-test-chatbot` with its own service names, volumes and network. MySQL and Ollama have no published host ports.

| Service | Local URL |
| --- | --- |
| Test Chatbot Admin Portal | http://127.0.0.1:5273 |
| Test Chatbot Client Portal | http://127.0.0.1:5274 |
| Test Chatbot health | http://127.0.0.1:4400/health |
| Test Chatbot Swagger | http://127.0.0.1:4400/api-docs |

The isolated admin login is `test-chatbot-admin@rsg.example`, with password `local-test-chatbot-admin` unless `TEST_CHATBOT_ADMIN_PASSWORD` was set before initial database startup. The isolated client login after fixture setup is `test-chatbot-alpha@rsg.example` with password `isolated-fixture-password`. Change the test signing keys and passwords before using a shared host. The API uses `NODE_ENV=test` so existing background jobs stay idle. Fixtures create checkpoint alerts explicitly.

Optional Compose environment settings are `TEST_CHATBOT_AI_ENABLED`, `TEST_CHATBOT_TIMEOUT_MS`, `TEST_CHATBOT_TOOL_MODE`, `TEST_CHATBOT_DB_PASSWORD`, `TEST_CHATBOT_ADMIN_PASSWORD`, `TEST_CHATBOT_ACCESS_SECRET`, `TEST_CHATBOT_REFRESH_SECRET` and `TEST_CHATBOT_PATROL_SECRET`. Use URL-safe characters for the database password because Compose interpolates it into the Prisma connection URL. Set credentials before the MySQL volume and admin account are created. Retain the access signing key while retaining assistant conversations because it also derives the conversation encryption key. The API additionally understands `AI_MAX_CONTEXT` and `AI_MAX_CONCURRENT_REQUESTS` when supplied as container environment variables.

## Existing RSG architecture

The backend uses Express, Prisma, MySQL and Swagger. Staff and client JWTs have separate authentication middleware. Staff management can be branch scoped and client records are scoped through client-owned branches. The two portals are separate React and Vite applications with their own API clients and layouts. The mobile app uses Expo.

The Prisma schema connects users to branches and clients. Attendance is linked to a user and optional shift. A patrol scan belongs to a checkpoint and user. The missed checkpoint job records alerts against branches based on elapsed time since the last scan. Shifts and rota assignments are separate records. Leave, incidents, welfare and occurrence book with handovers are existing plugins with their own tables. Client portal requests and monthly report exports are existing client capabilities. Workspace inspection found no separate task management module.

The normal launcher uses existing Docker and a Vite proxy targeting port 4000. The test portals use nginx to proxy their own API by Compose service name. Test schema setup deploys the normal Prisma migrations and adds fields missing from those migrations to the test database. The assistant creates its conversation and request tables through its plugin initializer.

## Assistant architecture

Both portals call the same test chatbot plugin via their existing authenticated API clients. The backend checks role and branch or tenant on every request. It matches simple commands locally. For requests that require interpretation it makes one Ollama request with a targeted allowlist, a 2,048-token context and a 96-token generation cap. The CPU test stack uses structured output to constrain the model to an intent. Native tool calling is available by setting `TEST_CHATBOT_TOOL_MODE=native`. Both modes use the same validator and executor. The model receives the business command and previous dataset name. The backend reads narrow fields and computes counts itself. The browser renders typed chart data with Chart.js.

The employee workflow stores a separate encrypted draft. Administrators enter private fields in a form, review a preview, then confirm with a password. The existing employee validator and service create the record and write the employee audit log. A preview expires after five minutes. A revision check and unique request IDs guard confirmation replays. A successful confirmation returns the real employee ID, including on same-request replay. If the server stops after creating a record and before storing its receipt, check the Employees page before starting another draft. Conversations expire after 24 hours and save a bounded activity history. The browser displays recent results during the current session.

The plugin reuses staff and client authentication, the employee creation schema and service, and patrol alerts from the existing scheduler. Through the backend plugin registry it also reuses the existing leave request, incident, approved client incident, welfare check, occurrence entry, handover and client request readers. Narrow assistant queries avoid loading full employee objects. Existing portal authentication endpoints remain the sign-in entry points. Employee filters for status, site, position and search and attendance date and site filters are passed through on the pages that support them.

## Commands and permissions

| Account | Examples |
| --- | --- |
| Admin | Show active security guard employees at Site Alpha · Find employees who joined this month · Missed patrols today |
| Admin or branch manager | Today's attendance · Show late check-ins · Show overtime records this month · Patrol scans this week · Show shift templates |
| Admin or branch manager | Show pending leave requests · Show pending handovers · Show welfare checks · Show occurrence entries · Show incidents |
| Client | Show attendance today · Patrol scans this week · Show sites · Show approved incidents · Show client requests · Open reports |
| In an existing conversation | Only Site Alpha · Make a chart for this · Next page |
| Chart examples | Show an attendance chart today · Compare attendance across sites · Show the employee joining trend this month |
| Any portal account | Hi · Good morning · Good moring · Yesterday attendance report |
| Any portal account | Today any problem or issues? · Any issues yesterday? |
| Admin or branch manager | Show SOS alerts today · SOS and incidents today |
| Admin in the isolated test stack | Add a new employee · Remove employee ID <employee ID> |

An issues query lists SOS alerts and incident reports for the requested calendar day in the browser’s time zone. Staff results follow branch permissions. Clients see approved incidents for their authorized sites. For a combined report with more than 20 results of either type, ask for SOS alerts or incidents separately to page through that type.

Run `node test-chatbot/issues-tests.mjs` against the isolated test stack to verify the combined report, date boundaries and permissions.

Greetings use the browser’s time zone, with UTC as the API fallback. Before noon they show yesterday’s attendance. From noon they show today’s attendance. The chatbot queries the authorized attendance window directly.

The remove command opens a preview for suspension using RSG’s existing employee status workflow. The admin confirms the name and employee ID before sign-in is blocked. RSG keeps the employee record and attendance history. When names are shared, use the employee ID from the candidates. To verify the new commands in the isolated stack, run `node test-chatbot/command-tests.mjs`.

The client AI dataset covers owned branches, attendance, checkpoint scans, dashboard totals, approved incidents, and the client's service requests. Each read checks current branch ownership from the signed-in client account. Clients lack permissions to create or suspend employees or manage admin roles. Managers need an assigned branch. The isolated test stack supports employee draft and confirmation workflows for its test admin. QRs establish checkpoint scan events. Existing missed checkpoint alerts identify a checkpoint or site and typically have no guard attribution. Chart time windows use UTC.

## Model and deployment estimates

The test machine reported an Intel Core i5-7500T, four logical CPUs, about 16 GiB RAM, Intel HD Graphics 630 and about 74 GiB free on C:. An RTX 4050 was unavailable on this host. The selected Qwen3 4B image is a roughly 2.5 GB model download. A 4B quantized model leaves more room for Docker, the database, and the KV cache than the 8B alternative. See [Qwen3 model sizes](https://ollama.com/library/qwen3).

Production sizing is an estimate pending load testing. A starting point for a low-concurrency site is 16–32 GiB RAM, an SSD with at least 20 GiB free for images/models/working space, and a supported NVIDIA GPU with about 6–8 GiB VRAM for a single 4B context. Confirm capacity and latency on the intended hardware. Local inference has no per-token API fee. Infrastructure cost is hardware and electricity. For example, 50 W average over 30 days is about 36 kWh, before any hosting or hardware costs. Multiply by the local electricity tariff.

## Files and rollback

- New backend files in `rsg-app-backend/src/plugins/test-chatbot` are `contracts.ts`, `index.ts`, `intent.ts`, `operations.ts`, `queries.ts`, `storage.ts` and `workflow.ts`.
- Each portal adds `src/plugins/test-chatbot/index.ts`, `TestChatbot.tsx` and `chatbot.css`. Client portal also adds `src/plugins/plugin.list.ts`.
- Existing files edited are the backend `src/plugins/plugin.list.ts`, admin portal `src/plugins/{index,plugin.list,types}.ts`, both portals' `src/components/layout/AppLayout.tsx`, admin `src/api/client.ts`, admin Employees and Attendance pages, client Attendance and Patrols pages, both web package manifests and lockfiles, and `docs/CHANGELOG-API.md`.
- New stack files in `test-chatbot` are `compose.yaml`, `Modelfile`, `portal.Dockerfile`, `portal.Dockerfile.dockerignore`, `portal.nginx.conf`, `schema.cjs`, `start.ps1`, `fixtures.cjs`, `smoke.mjs` and `resilience.mjs`. New documentation in `docs` includes this guide, `AI_TEST_REPORT.md` and `test-chatbot.openapi.json`.
- Stop the test stack and preserve its volumes with `docker compose -f test-chatbot/compose.yaml stop`. This stops the shared model used by the management chatbot. `TEST_CHATBOT_AI_ENABLED=false` disables the isolated API assistant. The management launcher appears when its authenticated assistant endpoint responds. Set `VITE_TEST_CHATBOT=false` to hide it in a management build.

See the [test report](AI_TEST_REPORT.md) for measured latency, token usage and current limitations.
