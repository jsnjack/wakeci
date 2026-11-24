# Access: who may do what

Read this before changing single sign-on groups, API key scopes, a route's
access check, or what the live updates send to whom.

## The model

A grant is a set of scopes on a set of jobs (`Grant` in `access.go`). The
scopes are `read` (lists, job files, builds, logs, artifacts), `run` (run,
abort, start, flush) and `write` (create, edit, delete, enable). They don't
include each other. A grant covers all jobs, including jobs added later, or
jobs by exact name and by name patterns in which `*` matches anything.
`write` only counts on a grant that covers all jobs, because a job runs
commands on the server and can reach every other job and secret.

What a request may do is an `Access`:

- **The admin password** (a password session or Basic auth) may do
  everything: `fullAccess`.
- **A single sign-on user** may do what the grants of their groups allow,
  united: a scope on a job is allowed if any of their groups allows it.
  Their groups are those the identity provider sent at login that exist in
  the settings, matched ignoring case. Someone in none of them gets the
  rule for people in no group, if the admin set one, and otherwise can't
  sign in.
- **An API key** may do what its own grant allows. A key made by a single
  sign-on user is also limited by what the creator's groups allow now
  (`Access.Within`), so it never does more than its creator. The key records
  the creator's groups (`CreatorGroups`), and every login of the creator
  records them again, so a person who left a group in Google loses it on
  their keys at their next login. A login refused because none of the
  person's groups is allowed records them too (`[]` for none, never null),
  so their keys can then do only what the rule for people in no group
  allows, which is nothing while it is off. Keys made with the admin password, and
  keys made before wakeci recorded the creator's groups (`CreatorGroups` is
  null), are limited by their grant only, the latter until their creator
  logs in.

Run parameters follow the same line: whoever may not edit jobs (an API key,
or a single sign-on user whose groups don't give `write` on all jobs) can't
send parameters that reference a secret or hold a quote, line break or NUL,
and `build.env` isn't expanded in their builds (`paramsUntrusted`,
`rejectUnsafeParams` on both routers' run route). Otherwise someone with
only `run` could read any secret through a job's parameter, or run commands
through `build.env`, which only `write` should allow.

## Untrusted run parameters

Run parameters go through `injectSecrets`, so a reference to a secret
would send it wherever the job sends that parameter. A line break, or a
quote on one line, would let the caller add variables such as `BASH_ENV`
to `build.env` through the documented `echo "NAME=$VALUE"`: godotenv
starts a new variable after a quoted value (`TARGET="a" BASH_ENV=...`).
Without quotes it reads the rest of the line as one value, checked for
godotenv v1.5.1. In their builds (`Build.untrustedParams`, passed to
`CreateBuild` because it starts the `on_pending` tasks), `build.env` values
skip `injectSecrets`, because godotenv expands variables and a job can
rewrite a param, so a reference could be put together after the check.
Cron, the password and write keep the old rules. This can't stop a job
that sends a secret to a destination taken from a parameter; such a job
trusts whoever can run it.

## Groups

Groups live in the `ssogroups` bucket under their lowercased name, each with
its grant. Only the admin password sees, adds, changes and removes them
(`/api/groups/`, `requireAdmin`); for anyone else the Settings page has no
groups section. A login is accepted when one of the groups the identity
provider sends exists, or when the rule for people in no group is set. The
section lists the groups, with how many people
with a current session are in each (`SessionStorage.GroupMembers`), and
edits them with the same picker as new API keys (`AccessPicker.vue`). It
shows before single sign-on is set up, with a note, so the groups can be
ready when it is.

The rule for people in no group is a grant of its own, stored as an
`SSOGroup` without a name under `ssoNoGroup` in the `global` bucket, so no
group's name can stand for it (`/api/nogroup`, `requireAdmin`; `noGroup` in
`/api/groups/`, null while it is off). `ssoGroupsAccess` applies it only
when none of a person's groups exists: a member of a group gets only the
groups' permissions, even if the rule allows more, so a narrow group never
loses to an outsider. It covers people the identity provider sends no
groups for too, and their API keys (`CreatorGroups` that match no group).
It is off until the admin allows it; it may give `write`, with a warning in
the editor, since everyone the identity provider lets in could then run
commands. Turning it off works like removing a group: the next request of
those it covered is refused, and their live connections close.

Only the admin password adds groups, in the settings or with a settings
file. wakeci 2.41 and older read the groups from `sso.groups` in
Wakefile.yaml; wakeci now ignores that key, so after an upgrade nobody can
sign in with single sign-on until the admin adds the groups. While single
sign-on is set up with no groups and no rule for people in no group,
wakeci logs a warning at startup (`ssoSignInClosed`).

## Where it is checked

`AuthMi` and `APIKeyAuthMi` put the request's `Access` in its context.
Every route then says what it needs with `requireAccess(scope, jobResolver)`
on both routers, the same way: the job comes from `{name}`, or from the
build's history entry for `/build/{id}` and `/storage/build/{id}/...`. A
request without an `Access` in its context is refused, so a route can't be
opened by a middleware that forgot to set one. Settings, updates and how
people use wakeci (`Access.SeesUsage`: who starts builds, request stats) need
`write`, since `write` can run any command on the server anyway; the queue
status and a user's own keys are open to every logged-in user.
`TestEveryAPIRouteChecksAccess` walks `apiRoutes` with a user whose grant
covers no real job and fails for any route that lets them through and isn't
listed as open.

Missing or wrong credentials get 401 (`refuseCredentials`), and a refusal
of what was asked for gets 403, so a client can tell "log in again" from
"not allowed". The 401 carries a Basic challenge only when the request sent
Basic auth: a browser shows its own password dialog for a Basic challenge
on the page's own requests.

The feed and the job list filter themselves with `Access.Reads`.

Each API key may send a burst of requests, refilled at a steady rate
(`apiKeyRequestLimiter`, after the key is verified); beyond that it gets
429 with `Retry-After`. Both are settings (`apiKeyBurst`, `apiKeyRate`;
a burst of 120 refilled at 10 a second unless changed), applied as soon as they are
saved and when wakeci starts; a client that saves the settings without
them keeps their values. The defaults are far above what clients send, so
they only slow down a loop that went wrong, and the limit is per key, so
one key can't use up another's requests.

Each key counts the requests that pass these checks, in total and per day
for the last 30 days (`Uses`, `UsesByDay`, the chart on the API keys page),
so the admin can see whether something still uses a key before revoking
it. The counts are kept in memory (`key_usage.go`) and saved with the
key's last use, which `touchAPIKey` writes at most once a minute, and by
`flushAPIKeyUses` when wakeci stops; the list adds what isn't saved yet, so
it is exact, and a crash loses at most a minute of counts. An MCP tool's
call of a route carries `mcpCallKey`, so it is checked but neither counted
nor limited again: a tool call is one request.

The access is computed from the groups as they are on every request, not
kept in the session, so a change in the settings applies to the members'
next request. A user whose groups now allow nothing gets 403 from `AuthMi`,
and the page logs out, as it does on any 401. Sessions keep the groups the identity provider sent
(`session.groups`); a single sign-on session saved before sessions kept
them is ended when wakeci loads it, so that user logs in once more.

## MCP

`/mcp` (`mcp.go`) serves the API as MCP tools, on the key router only, so
it needs an API key. It is stateless: one HTTP request per call, no
session to re-check after a revoke. Each tool makes the matching API
request to the key router in-process, with the caller's key, address and
a `wakeci-mcp` User-Agent, so scopes, jobs, `rejectUnsafeParams`, the
audit log, the request limit and the error messages are those of the API.
The inner request gets a fresh context (only cancellation follows), since
the MCP request's carries its chi route and audit record.

- **Every request to `/mcp` goes to the key router** (`routeAPIKeys`), with
  or without a key. Without one, also with the password, it gets 401 with
  `WWW-Authenticate: Bearer realm="wakeci"` and "send an API key"; that
  isn't a failed attempt, so a client missing its header isn't blocked.
- **`GET /mcp` gets 405** (`Allow: POST`): the server is stateless and has
  no stream to open, which MCP says to answer so.
- **No OAuth.** After a 401 an MCP client may look for OAuth metadata under
  `/.well-known/`; those paths answer 404, not the web UI's page.
- **A key lists only the tools its scopes allow** (`addTool` checks each
  tool's `Meta["scope"]`), and the server's instructions name the scope it
  lacks. Calling an unlisted tool is an unknown tool. The help page lists
  every tool (`mcpCaller.access` is nil there).

## Live updates

A WebSocket client keeps the access it was opened with. The hub sends a
build's updates and log lines (`MsgBroadcast.Job`, which is never sent to
the page) only to clients that may read the job, and the queue status to
everyone; a message about a job that doesn't name it goes to the admin
password only. After a group changes, `onSSOAccessChange` calls
`Hub.CloseRestricted`, which closes every connection that wasn't opened with
the admin password, and the page opens it again at once with the new access.
On every reconnection `App.vue` reads `/auth/_isLoggedIn` again and counts
`ws.reconnects`, which the feed, jobs and build pages watch to load their
data again, so a member sees what a change allows without a reload (and
what was sent while the connection was down).

## The pages

`/auth/_isLoggedIn` returns the user, whether it is the admin password, and
the grants. The store's `can(scope, job)` and `canAny(scope)` mirror the
backend's rules to hide what the user can't use: run and abort buttons,
editing, the settings link. The API checks every request regardless. A 401
logs the page out. A 403 logs it out only if `/auth/_isLoggedIn` fails too;
otherwise the request was something the user's groups don't allow, and the
page shows the error and reads the permissions again.

A build aborted from the page or the API says who aborted it in its task
log (`abortedBy`): the single sign-on email, the API key's name and ID, or
"with the admin password". Everyone who may read the build sees it, unlike
the people on the analytics page, which only the admin password sees.

## Changing a key

`POST /api/keys/{id}` (`HandleAPIKeyUpdate`) renames a key, changes the
jobs it covers and removes scopes; Edit on the Keys page opens
`KeyEditView.vue` with the same picker as a new key. The token stays the
same, so whatever uses the key gets the change without a new token, at its
next request: `verifyAPIKey` reads the key on every request, an MCP tool
call is a request, and keys can't open a WebSocket.

- **Scopes only shrink.** The token may be kept somewhere chosen for what
  it could do when it was handed out, so a change can't add a scope: a
  read key in a dashboard must not start running jobs, or with `write`,
  any command. A key that needs more is a new key with a new token. The
  expiry stays as created too.
- **Who.** The admin password changes any key, a single sign-on user only
  their own; someone else's key is a 404 to them, as with revoke.
- **Added jobs stay within the groups.** A job the key didn't cover before
  must be one the kept scopes are allowed on (`checkAPIKeyChange`): by the
  groups of the single sign-on user who changes their key, or, when the
  admin password changes a single sign-on user's key, by the creator's
  groups, which limit the key on every request anyway, so the admin isn't
  shown a change that does nothing. Patterns and all jobs are left to
  `Within`, as when a key is created. What the key already had isn't
  checked again, so a person whose groups lost a scope can still rename
  their key.
- **Same lock as creating.** The change holds `apiKeyOwnersMu`, so a
  revoke of the person, another change or the creator groups a login
  records can't come between the check and the save. It reads the key
  again in the transaction that saves it, keeping the uses recorded
  meanwhile, and answers 404 for a key revoked meanwhile instead of
  writing it back.
- **Audit.** `key.change` names the key, its creator, the new name and
  grant, and the old ones as `oldName`, `oldScopes`, `oldAllJobs`,
  `oldJobs` and `oldPatterns`. The Keys page shows when and by whom a key
  last changed (`UpdatedAt`, `UpdatedBy`).

## Revoking a person

The admin password (password login or Basic auth) lists and revokes every
key and can revoke all keys of a person (`DELETE /api/keys/?createdBy=`);
an SSO user lists and revokes only keys with their email, and someone
else's key is a 404 to them. Offboarding is this manual step: wakeci can't
see a Google account go (custom SAML apps get no provisioning), and keys
used by agents mean their owner may never sign in again, so expiring keys
on inactivity would break live automation.

- **Sessions end first.** Revoking a person's keys also ends their
  sessions, first and under `apiKeyOwnersMu`, which key creation takes
  too, so a session they still have can't make a new key.
- **Their WebSockets close.** Ended sessions (revoke, logout, expiry,
  password change) are passed to `SessionStorage.OnEnd`, which closes the
  WebSockets opened with them (`Hub.CloseSessions`), since `/ws` only
  checks auth at the upgrade. A request can pass `AuthMi` and register
  only after its session ended, so the hub checks the session again when
  it registers a client.
- **Everyone can be signed out.** The admin's person list
  (`APIKeysData.People`) includes everyone signed in with SSO, so someone
  without keys can be signed out too.
- **Older logins are refused.** A revoke also records a cutoff per person
  (`SessionStorage.revoked`): an SSO login whose signed assertion was
  issued before it, plus a minute for clock skew, is refused by `NewSSO`,
  under the same lock as `DeleteUser`, so a login obtained before the
  offboarding can't recreate a session. A fresh login still works unless
  Google stopped the account.

## What it doesn't do

Group membership comes from the identity provider at login, so a person
removed from a group in Google keeps it until their session ends (12 hours)
or the admin revokes their access. There are no per-user permissions: a
person gets what their groups allow, or, in none of them, what the rule for
people in no group allows.
