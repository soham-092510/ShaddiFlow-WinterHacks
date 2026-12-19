# ShaadiFlow AWS Deployment Guide and Pre-Deployment Authorization Checklist

Status: **LOCAL_VALIDATED / NOT_YET_DEPLOYED**. No AWS resources have been provisioned and no charges have been incurred.

## Architecture Summary

- **Frontend Hosting**: AWS Amplify Hosting (`amplify.yml`) runs `npm run build:client` (`vite build`), serves `dist/`, and configures `VITE_API_BASE_URL`, `VITE_COGNITO_REGION`, `VITE_COGNITO_USER_POOL_ID`, and `VITE_COGNITO_CLIENT_ID` (leaving them blank locally keeps Vite proxy + Express SQLite mode).
- **CI/CD**:
  - `.github/workflows/ci.yml` runs on every push and PR to `main`: `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, and `sam validate --lint`.
  - `.github/workflows/deploy-backend.yml` is a manual OIDC-authenticated (`workflow_dispatch`, requiring `DEPLOY` confirmation and `AWS_DEPLOY_ROLE_ARN` secret — zero long-lived admin keys) SAM deploy pipeline.
- **API Layer**: Amazon API Gateway HTTP API (`ShaadiFlowHttpApi`) with explicit CORS (`AppBaseUrl`, `http://localhost:5173`, `http://localhost:3001`) and `CognitoJwtAuthorizer` enforcing JWT authentication on all protected organizer/coordinator routes.
- **Authentication & RBAC**: Amazon Cognito User Pool (`ShaadiFlowUserPool`), SPA client (`ALLOW_USER_SRP_AUTH`, `ALLOW_USER_PASSWORD_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`), plus `organizer` and `coordinator` User Pool Groups (`OrganizerGroup`, `CoordinatorGroup`). The frontend (`src/lib/cognito.ts` + `src/lib/auth.tsx`) automatically switches to direct Cognito HTTPS login when `VITE_COGNITO_CLIENT_ID` is set, disables one-click demo bypass in cloud mode, and sends the ID token in `Authorization: Bearer <token>`. `organizerApi.ts` also enforces defense-in-depth claims checks returning `401` and `403`.
- **Compute**: **9** self-contained ESM AWS Lambda bundles (`dist-lambdas/<name>/index.mjs`, built with `esbuild`, Node.js 22 runtime, `x86_64`, X-Ray active tracing, structured JSON error logging via `withLambdaErrorHandling`):
  - `RsvpProcessorFunction` — `POST /api/invitations/{token}/rsvp` and `POST /api/public/invitations/{token}/rsvp` (public, token-scoped)
  - `InvitationValidatorFunction` — `GET /api/public/invitations/{token}` (public, token-scoped)
  - `GuestImporterFunction` — `POST /api/weddings/{weddingId}/guests/import-csv` (Cognito JWT)
  - `SlotAllocatorFunction` — `POST /api/weddings/{weddingId}/slots/allocate` (Cognito JWT, read-only DynamoDB)
  - `SeatingOptimizerFunction` (`1024 MB`, `60s`) — `POST /api/weddings/{weddingId}/optimize/{eventId}` (Cognito JWT)
  - `ConstraintValidatorFunction` — `POST /api/weddings/{weddingId}/constraints/validate` (Cognito JWT, read-only DynamoDB)
  - `ReportGeneratorFunction` — `GET /api/weddings/{weddingId}/reports/{type}/csv` (Cognito JWT, DynamoDB + S3)
  - `NotificationDispatcherFunction` — `POST /api/notifications/dispatch` (Cognito JWT, EventBridge + conditional scoped SES)
  - `OrganizerApiFunction` — **full cloud-parity Organizer & Coordinator API** covering every frontend route (`overview`, `guests` CRUD + check-in RBAC, `venue`, `invitations` list/regenerate/revoke/dispatch, `rsvps`, `events`, `slots` PATCH, `catering`, `coordinator`, `settings`, `seating`, `approve`, `DELETE` version archive, `lock`, `move`, `demo/late-rsvp`, `demo/reset`, plus public `health`, `aws-status`, and token-redacted `demo-invites`).
- **Orchestration**: AWS Step Functions (`OptimizationStateMachine`, `aws/state-machine/shaadiflow-optimizer.asl.json` — 13 reachable states, 10 substitutions, `Retry` and `Catch`). Every `Task` state defines `ResultPath` to preserve `$.weddingId` / `$.eventId`; JSON-body Lambda responses are decoded with `States.StringToJson($.body)` via `ResultSelector`; `EvaluateFeasibility` reads `$.constraintCheck.parsed.hardInfeasible`; `ValidatePreferences` routes to `SlotAllocatorFunction` (not `InvitationValidatorFunction`).
- **Persistence**: Amazon DynamoDB single-table (`ShaadiFlowTable`, `PAY_PER_REQUEST`, `PK`/`SK` + `GSI1`, SSE enabled, PITR enabled) via `server/storage/dynamodbAdapter.ts`. Local dev retains SQLite (`node:sqlite`) automatically via `server/storage/storeFactory.ts`.
- **Observability**: **9** explicit `AWS::Logs::LogGroup` resources, each configured with `RetentionInDays: 14` to prevent unbounded CloudWatch storage costs.
- **Storage and Events**: Private AES-256 Amazon S3 bucket (`ExportsBucket`, 30-day lifecycle expiry), Amazon EventBridge custom bus (`ShaadiFlowEventBus`), optional Amazon SES sender (`SesFromEmail`, IAM scoped by `ses:FromAddress`). Zero wildcard `Resource: '*'` statements exist in `aws/template.yaml`.

## Exact AWS Resources Created on `sam deploy`

1. `AWS::Serverless::HttpApi` (`ShaadiFlowHttpApi`) with `CognitoJwtAuthorizer`
2. `AWS::Cognito::UserPool`, `AWS::Cognito::UserPoolClient`, `OrganizerGroup`, `CoordinatorGroup`
3. `AWS::DynamoDB::Table` (`shaadiflow-prod`, `PAY_PER_REQUEST`, `GSI1`, SSE, PITR)
4. `AWS::S3::Bucket` (`shaadiflow-exports-prod-<AccountId>`, private, AES-256, 30-day expiry)
5. `AWS::Events::EventBus` (`shaadiflow-events-prod`)
6. `9x AWS::Lambda::Function` + least-privilege execution IAM roles
7. `9x AWS::Logs::LogGroup` (`RetentionInDays: 14`)
8. `AWS::StepFunctions::StateMachine` (`shaadiflow-optimizer-prod`) + invocation IAM role (5 invoked Lambdas)
9. `AWS::Amplify::App` (configured separately in AWS Amplify Console connected to GitHub `main`)

## Estimated Costs (ap-south-1 / Hackathon Scale)

For typical judging traffic (< 5,000 requests/month), comfortably within AWS Free Tier / \$100 Winter Hacks credits:

| Service | Expected Monthly Cost (Demo Traffic) | Ongoing Charge Risk |
|---|---|---|
| AWS Amplify Hosting | \$0.00 (Free tier: 1,000 build mins, 15 GB served) | Pay-per-GB beyond free tier |
| API Gateway HTTP API | \$0.00 (1M req/mo free first 12 mo, then ~\$1.00/M) | Very low |
| AWS Lambda (9 functions) | \$0.00 (1M req & 400k GB-sec free) | Very low |
| AWS Step Functions (Standard) | \$0.00 (4,000 state transitions/mo free) | ~\$0.025 per 1,000 transitions after free tier |
| Amazon DynamoDB (`PAY_PER_REQUEST`) | \$0.00–\$0.25 (25 GB free; PITR adds minor storage fee) | PITR bills ~\$0.20/GB-mo if data grows |
| Amazon S3 Exports | \$0.00 (< 1 GB, 30-day auto-expiry) | Minimal |
| Amazon Cognito | \$0.00 (up to 10,000 MAU free tier) | Low |
| Amazon EventBridge | \$0.00 (custom bus events < 100k free) | Very low |
| Amazon X-Ray Tracing | \$0.00 (first 100k traces/mo free) | Disable if heavy load |
| CloudWatch Logs (14-day retention) | \$0.00 (5 GB free) | Low (auto-expires after 14 days) |
| **Total Estimated (Hackathon Month)** | **~\$0.00 – \$1.00** (covered by \$100 credit) | Set AWS Budget alert at \$10 / \$50 |

## Required AWS Permissions & Local Prerequisites

- Install the **AWS CLI v2** (currently not installed on this machine; SAM CLI `1.175.0` is installed at `D:\venvs\sam\Scripts\sam.exe`).
- Configure credentials securely via `aws configure` (never commit `.env` or keys).
- IAM deployment permissions for CloudFormation, S3 (SAM artifact bucket + exports bucket), IAM role creation, Lambda, API Gateway v2, Step Functions, DynamoDB, Cognito, EventBridge, CloudWatch Logs, and Amplify.
- Verified email address in Amazon SES only if setting `SesFromEmail`.

## Remaining Honest Notes Before Live Production

1. **Step Functions draft save step**: `SaveDraftVersion` re-invokes `SeatingOptimizerFunction` with `persistDraft: true` (deterministic extra run) rather than persisting the prior `OptimizeSeating` payload directly.
2. **Live AWS execution untested**: All validation so far is local (`sam validate --lint`, `sam build`, `InMemoryDynamoClient`, and dynamic bundle cold-start imports). End-to-end execution against real AWS endpoints and Cognito can only be verified after deployment.
3. **Amplify SPA Rewrite Rule (Required in Console)**: In Amplify Hosting -> **Rewrites and redirects**, add:
   - Source: `/<*>`
   - Target: `/index.html`
   - Type: `200 (Rewrite)`
   Without this rule, refreshing deep links such as `/app/seating` or `/invite/<token>` returns `404`.
4. **Password Policy**: Create Cognito users with permanent passwords matching the policy (`10+` chars, upper, lower, number, symbol) using `aws cognito-idp admin-set-user-password --permanent`.

## Exact Deployment Commands (Run ONLY After Authorization)

```powershell
# 1. Build frontend, Express server, and all 9 self-contained Lambda bundles
npm run build

# 2. Validate and build SAM stack
D:\venvs\sam\Scripts\sam.exe validate --lint --template-file aws/template.yaml
D:\venvs\sam\Scripts\sam.exe build --template-file aws/template.yaml

# 3. Deploy stack (prompts for region, Environment, AppBaseUrl, optional SesFromEmail)
D:\venvs\sam\Scripts\sam.exe deploy --guided --template-file .aws-sam/build/template.yaml

# 4. Seed the 400-guest demo dataset into DynamoDB (idempotent; add --force to re-seed)
$env:DYNAMODB_TABLE = "<TableName output>"
$env:AWS_REGION = "ap-south-1"
npx tsx scripts/seed-dynamodb.ts

# 5. Create initial Cognito users and assign role groups
aws cognito-idp admin-create-user --user-pool-id "<UserPoolId>" --username "organizer@shaadiflow.example"
aws cognito-idp admin-add-user-to-group --user-pool-id "<UserPoolId>" --username "organizer@shaadiflow.example" --group-name organizer
aws cognito-idp admin-create-user --user-pool-id "<UserPoolId>" --username "coordinator@shaadiflow.example"
aws cognito-idp admin-add-user-to-group --user-pool-id "<UserPoolId>" --username "coordinator@shaadiflow.example" --group-name coordinator

# 6. Connect AWS Amplify Hosting to GitHub: soham-092510/ShaddiFlow-WinterHacks (branch: main)
#    Set environment variable: VITE_API_BASE_URL = <HttpApiUrl output>
```

## Rollback / Teardown

```powershell
D:\venvs\sam\Scripts\sam.exe delete --stack-name shaadiflow-prod
```

Empty `shaadiflow-exports-prod-<AccountId>` in S3 first if it contains exported CSVs, because CloudFormation cannot delete a non-empty bucket.

## Pre-Deployment Authorization Checklist

- [ ] AWS account created and Winter Hacks \$100 credit code redeemed (or Free Tier verified)
- [ ] AWS Budget alert configured (recommended: \$10 warning / \$50 cap)
- [ ] AWS CLI v2 installed and authenticated via `aws configure`
- [ ] Reviewed and authorized GitHub commit & push of current uncommitted changes
- [ ] Confirmed whether to deploy with current serverless scope + documented gaps (or wire Cognito SRP login in `src/lib/auth.tsx` first)
- [ ] Explicit approval given to execute `sam deploy --guided` and connect AWS Amplify Hosting
