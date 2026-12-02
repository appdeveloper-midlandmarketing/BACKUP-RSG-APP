# RSG Test Chatbot test report

Tested on 26 November 2026 in the `rsg-test-chatbot` Docker Compose project using isolated MySQL fixtures. The suite uses actual MySQL reads and the existing employee service. The only employee accounts it creates use synthetic `rsg.example` addresses.

## Verified

| Scenario | Observed result |
| --- | --- |
| Login and role checks | Staff, employee and client credentials were tested against both portal route groups. Unauthorized requests were rejected. |
| Employee filters | Status, position and site combined. The browser opened Employees with those filters in the URL. |
| Missed patrols | The query returned seeded checkpoint alerts. A follow-up narrowed the result to Site Alpha and generated a chart. |
| Attendance and patrol | Client API returned Site Alpha data only. The browser rendered a dated attendance chart with one Alpha row and no Beta rows. |
| Tenant isolation | Cross-client site queries and conversation reads were rejected. Client administrative actions and navigation were blocked. |
| Employee workflow | Multi-step draft, editable preview, invalid phone, superseded confirmation, creation, duplicate replay, duplicate employee email, cancellation and conversation removal passed. The Admin dashboard launcher displayed the draft form in the browser. |
| Multiple details | Labeled name, position and site in one message populated the draft. Private fields used the employee form payload. |
| Operational readers | Leave, handovers, welfare, occurrence and incident list calls were executed. Client requests and approved incidents were available to the client account. |
| Prompt and private data handling | An injection-style request returned no records. A password in chat was rejected. |
| Concurrency | Two simultaneous client requests each returned only their own site. |
| Confirmation expiry | A test-only update aged a synthetic encrypted draft. Its original confirmation returned HTTP 409 with `CONFIRMATION_EXPIRED`. |
| Ollama interruption | Stopping the test Ollama container produced HTTP 503 for inference. A deterministic attendance query still returned HTTP 200. |
| Database interruption | Stopping test MySQL returned a structured HTTP 401. After MySQL became healthy, an authenticated attendance query succeeded. |
| Local inference | “Which of our premises do we cover?” produced a validated site query and returned the authorized fixture site. |
| Build | Backend TypeScript, client build and both isolated Docker portal images built. The existing admin `npm run build` still reports two TS2322 errors in the Leave plugin. The isolated admin image builds with Vite. |

## Current limitations

- The checkpoint scheduler reports overdue checkpoint scans. The application has no assigned patrol-round or route-completion model, so guard-level missed patrol rankings, reassignment, cancellations and shift-aware patrol completion remain unavailable.
- The assistant lists shift templates. Detailed rota reasoning and task creation are pending. The workspace has no independent task module.
- The assistant does not infer who was scheduled but has not checked in. It can read recorded absence, late, overtime and open attendance records.
- Employee document uploads stay in the existing Employees portal. Additional employee fields can be edited there. The chat uses the existing free-text position and has no department ID to resolve.
- Operational readers support a total KPI. Rich grouped charts are implemented for core datasets. Client results from capped existing readers inherit their source limits.
- Date windows are UTC. Comparison across authorized sites is available for core datasets. Explicit two-site comparison and site-local window boundaries remain pending.
- Conversation state expires after 24 hours. History keeps activity summaries. This report does not establish sustained production throughput or RTX 4050 performance.
- The existing authentication middleware reports HTTP 401 during a database outage. This can appear as an authentication failure in the portal.
- Native tool calling is optional. An early native test exhausted the generation budget on this CPU. The validated structured-output route is the default. Model accuracy beyond the exercised phrasing and tenant remains unmeasured.

## Measured performance

One successful Qwen3 4B CPU request on 26 November 2026 used **82 input tokens** and **17 output tokens**. Ollama reported 11.907 seconds to load, 4.777 seconds of prompt processing, 3.657 seconds of generation and 20.348 seconds total. The test client measured 20.429 seconds end to end. The earlier 60-second configuration timed out on a cold native-mode request.

The same API process recorded 35 commands during the smoke run, including 21 deterministic matches and one model call. Average server command latency was 609 ms across the mixed workload. The seven tool errors correspond to deliberately invalid, forbidden or conflicting test requests. Model concurrency peaked at one. These results are a single test run, with no production load estimate derived from it.

## Reproduce

Run `node test-chatbot/smoke.mjs --model` against the started test stack. Run `node test-chatbot/resilience.mjs` to exercise expiry and stop and restart the isolated database and model containers. The tests create additional synthetic employee records on subsequent runs to verify duplicate prevention without deleting data.

Run `node test-chatbot/command-tests.mjs` for the greeting and suspension commands. Verified morning, afternoon and evening reports, client site scope, duplicate names, cancellation, confirmation replay and blocked sign-in after suspension of a synthetic employee. The browser check also verified the attendance reply, employee preview and cancel control.

Run `node test-chatbot/issues-tests.mjs` for the issues report. Verified combined and individual SOS and incident reads, the browser time-zone day boundary, empty results, site follow-ups, manager branch scope and approved-only client results using synthetic records.
