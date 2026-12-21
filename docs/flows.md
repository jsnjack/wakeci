# Key flows

Read this before changing a main path through the code: startup, job
registration, running and aborting a build, task output, login, API key
routing, live updates, stopping and restarting, or the audit log.

1. **Startup** (`main.go`): parse flags → init logger → load `WakeConfig` → open
   BoltDB → bootstrap buckets/default password → start WebSocket hub, cron,
   job watcher → `RestoreQueue`, `FinishInterruptedBuilds`, `MarkInterruptedBuilds`,
   `BackfillBuildStats` → cleanup ticker → bind the port → interrupted builds
   run their remaining hooks, `Queue.Take` starts the restored builds → serve HTTP (or
   HTTP+HTTPS via autocert on port 443).
2. **Job registration**: job YAML files in `jobdir` are scanned at startup
   (`ScanAllJobs`) and watched via fsnotify (`InitJobWatcher`); each
   create/write/remove re-syncs the job's entry in the `jobs` BoltDB bucket
   and its cron schedule.
3. **Running a build**: `RunJob` creates a `Build`, expands `include`/`block`
   tasks, writes a workspace + wakespace + build config snapshot, and adds it
   to the `Queue`. The queue starts it when a concurrency slot is free.
4. **Task execution**: `Build.runTask` runs each task's `run` command via
   `go-cmd`, streaming stdout/stderr into `task_N.log` (in the build's
   wakespace dir) through `ProcessLogEntry`, which also broadcasts lines to
   subscribed WebSocket clients. This log path is independent of the
   application's own diagnostic logging (see Gotchas in [AGENTS.md](../AGENTS.md)). An abort (the API or
   the job `timeout`) goes through `Queue.Abort` to `Build.requestAbort`,
   which closes the channel of the build's current `abortScope`; `runTask`,
   the condition wait, `runOnStatusTasks` and `Start` all check it.
5. **Login**: the password form posts to `/auth/login`. Single sign-on is a
   SAML 2.0 SP-initiated flow: `/auth/sso/login` redirects to the identity
   provider with an AuthnRequest and sets a signed login-state cookie holding
   the request ID; the identity provider posts the SAMLResponse to
   `/auth/sso/acs`, which checks the signature against the metadata
   certificate, issuer, audience, recipient, validity window and
   `InResponseTo`, then requires one of the groups in the settings in the
   `groups` attribute, or the settings' rule for people in no group
   (`ssoAdmits`), and creates the same kind of session cookie, which
   keeps the groups it was sent. API clients use an API key or Basic auth
   with the password.
6. **API keys**: `routeAPIKeys` sends every request with
   `Authorization: Bearer wk_...` to a separate router (`newAPIKeyRouter`)
   that only has the routes keys may use. `APIKeyAuthMi` checks the token
   against the hash in the `apikeys` bucket and its expiry, then each route's
   `requireAccess(scope, jobResolver)` checks the scope and the job: from
   `{name}`, or from the build's history entry for `/build/{id}` and
   `/storage/build/{id}/...`. A route not registered there gets 403; an
   `/api` path that no router has gets 404 (405 for another method's path),
   so a mistyped URL doesn't look like a refusal. The session routes check
   single sign-on users the same way, with what their groups allow
   ([docs/access.md](access.md)). The feed and job list filter
   themselves with `accessFromContext`.
7. **Live UI updates**: `Build.BroadcastUpdate` persists build state to the
   `history` and `buildstats` buckets (and `queue` while pending)
   and pushes it over `WSHub` to any client subscribed to that build/feed
   topic. Queue state (stopping, abort time, version) goes out as
   `queue:status`, which `App.vue` subscribes to on every connection for the
   banner. The build page also fetches the build as it connects, for an
   update sent before it listened; it drops the answer if a live update came
   while it waited, since the browser may deliver that answer after later
   updates, and the server saves each update as it sends it.
8. **Stop, restart and update**: a signal or an update drains the queue,
   saves queued builds and sessions, and restarts in place; the banner's
   Restart now aborts the running builds at once
   ([docs/restart.md](restart.md)).
9. **Audit log**: `LogMi` gives each request a `requestInfo` (log ID, IP,
   `X-Forwarded-For`); `AuthMi` and `APIKeyAuthMi` record who made it with
   `setRequestUser` once the credentials check out, and the request line
   names them. `AuditMi`, registered before the auth middleware on both
   routers, writes one `msg=audit` line for every request that can change
   something, with the event from `auditedRoutes`, what handlers added with
   `addAuditAttrs`, and the status. Logins, logouts and scheduled builds
   call `audit` / `auditScheduled` themselves.
