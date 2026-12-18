# Administering wakeci

Use [Wakefile.yaml](../README.md#configuration-and-storage) for startup
options. Use **Settings** for changes that should take effect while wakeci
runs. Sign in with the admin password to change that password, manage SSO
groups or import and export settings.

## Set up SAML single sign-on

The admin password still works after you enable SSO. Use HTTPS for SSO
unless you're testing on localhost.

1. Create a SAML 2.0 app at your identity provider. For a server named
   `ci.example.com`, use `https://ci.example.com/auth/sso/acs` as the
   assertion consumer service (ACS) URL and `https://ci.example.com` as
   the entity ID.
2. Send the user's primary email as `NameID` and group names in the
   `groups` attribute. In Google Workspace, use the `EMAIL` Name ID format
   and map **Group membership** to `groups`. Give the intended groups
   access to the app.
3. Download the identity provider's metadata XML. Save it outside
   `jobdir` and add these entries to `Wakefile.yaml`, adjusting the
   hostname and path for your server.

   ```yaml
   hostname: ci.example.com
   sso:
     idpmetadata: ./idp-metadata.xml
   ```

4. Under **Settings → SSO groups**, add the group names the provider sends
   and choose their scopes and jobs. Restart wakeci to load the metadata.
   Replace the file and restart again when the provider changes its
   signing certificate.

The hostname sets the default ACS URL. If you omit it, set `sso.acsurl`
explicitly. The default `sso.entityid` is the scheme and host of the ACS
URL. Both values must match the SAML app. Setting `hostname` alone leaves
the HTTP port unchanged. To have wakeci serve HTTPS itself, set `port: 443`
and make ports 80 and 443 available to the service.

Group names match regardless of case. People in multiple groups get the
combined permissions of those groups. By default, people with no matching
group cannot sign in. **Everyone else** under **Settings → SSO groups** grants access to anyone the
provider admits who matches none of your groups, including users for whom
it sends no groups. Check `login.sso` in the [audit log](#audit-log) to
see which groups wakeci received for a rejected login.

## Limit access to jobs

SSO groups and API keys use the same independent scopes. Choose jobs by
name or pattern (`test_*`), or select all jobs, including future ones.

| Scope | Allowed actions |
| --- | --- |
| `read` | List jobs and builds, view job files, and read logs and artifacts. |
| `run` | Queue jobs, start queued builds, abort builds and flush task logs. |
| `write` | Create, edit, delete, enable and disable jobs. Requires all jobs because editing a job lets its author run commands as the server user. |

Anyone who can run a job can supply its parameters. Quote parameter
expansions in Bash and keep control of where the job sends secrets. For
API keys and SSO users without `write`, wakeci rejects run parameters
containing secret references, quotes, line breaks or NUL. It also skips
secret substitution in `build.env` for those builds.

### Manage API keys

The **API keys** page shows each key's last use and daily request counts
for the last 30 days. The admin can manage all keys. SSO users manage
their own keys, which are limited by their groups' permissions. Editing a
key can change its name and jobs or remove scopes without changing the
token. Create a new key to add a scope or change the expiry.

Send the token as `Authorization: Bearer <token>`. Use `GET /api/whoami`
to check what it can do. A key cannot manage other keys, change server
settings or open a WebSocket. The REST API also accepts Basic auth with an
empty username and the admin password. MCP requires an API key.

| HTTP status | What to check |
| --- | --- |
| `401` | Check for missing, expired or incorrect credentials. |
| `403` | Check whether the route accepts keys and whether the caller has the required scope for this job. |
| `429` | Wait the number of seconds in `Retry-After`. Each key allows a burst of 120 requests by default and recovers 10 requests per second. An MCP tool call counts as one request. |

### Revoke a person's access

wakeci receives group membership at sign-in. Disabling an account at the
identity provider leaves existing sessions and keys active. SSO sessions
last 12 hours and password sessions last five days. Both survive restarts.

1. Disable the person's access at the identity provider to prevent a new login.
2. Sign in with the admin password. In **API keys**, find the person and
   select **Revoke access**. This ends their sessions, closes their live
   connections and revokes their keys.
3. If they knew the admin password, change it. This signs out other
   password sessions. Separately revoke and replace keys under **Created
   with the admin password**, since those keys survive password changes.

See [Access](access.md) for details on group changes and key permissions.

## Export or import settings

Under **Settings → Settings file**, download the YAML or import a saved
copy. The file excludes the password, API keys and sessions. This example
keeps the default build and request limits and lets a release team run
and read the [example job](../README.md#run-a-job).

```yaml
concurrentBuilds: 2
buildHistorySize: 200
apiKeyRate: 10
apiKeyBurst: 120
ssoGroups:
  - name: Release team
    scopes: [read, run]
    jobs: [release-info]
ssoNoGroup: null
```

An import changes only the settings present in the file. **Supplying
`ssoGroups` replaces the entire list.** Use `ssoGroups: []` to remove every
group and `ssoNoGroup: null` to turn off **Everyone else**. wakeci
validates the [whole file](settings.md#the-settings-file) before applying it.

To import on a stopped server, including before its first start, save the
file as `settings.yaml` outside `jobdir` and run this from the server's
working directory.

```bash
./wakeci --config Wakefile.yaml --import-settings settings.yaml
```

## Stop or update the server

On SIGTERM or SIGINT, wakeci queues new builds and waits for running
builds until `draintimeout`. **Restart now** or a second signal aborts
running builds immediately. Their `on_aborted` and `finally` tasks have up
to two more minutes. A third signal ends that wait. Queued builds start
after the restart. After a crash, wakeci runs the remaining cleanup hooks
with `WAKE_INTERRUPTED=true` and skips tasks that already started.

For systemd, adapt the user, group and paths in the
[example unit](../config/wakeci.service). Keep `KillMode=mixed` so the
first signal goes only to wakeci. Set `TimeoutStopSec` longer than
`draintimeout` plus three minutes. The example uses `35min` for a `30m`
drain timeout.

**Settings** checks GitHub for updates. On Linux x86-64, wakeci can install
a release if it can write to its binary's directory and the binary has no
file capabilities. The systemd unit grants `CAP_NET_BIND_SERVICE` to the
service for ports 80 and 443. An update checks the download's SHA-256 and
version, keeps the old binary as `wakeci.previous` and restarts after
waiting for builds.

When a different version opens an existing database, wakeci tries to save
a copy named `wakeci.db.before-<version>-<UTC time>` before it writes to the
database. It keeps the latest three copies. Check that the backup exists
before [rolling back](restart.md#design-decisions). To reclaim unused
database space, stop wakeci and run `./wakeci --compactdb` with the same
configuration.

## Audit log

wakeci writes sign-ins and changes, including refused attempts, to stderr
with `msg=audit`. Under systemd, filter the journal with
`journalctl -u wakeci | grep msg=audit`. For example, a successful job run
produces a line like this.

```text
time=2026-11-05T11:02:41Z level=INFO msg=audit server=ci.example.com event=build.run outcome=ok auth=sso user=alice@example.com job=release-info build=42 params="[\"VERSION\"]" status=200 method=POST path=/api/job/release-info/run ip=198.51.100.4 logID=b7RtM
```

| Field | Meaning |
| --- | --- |
| `server` | Configured hostname or the machine's name. |
| `event`, `outcome` | Action and result (`ok`, `failed` or `rejected`). A group restriction or a revoked login can cause an SSO rejection. |
| `auth` | `password`, `sso`, `basic` or `apikey`. |
| `user`, `apiKey` | SSO email or the key creator's email when known, and the key ID when used. The shared admin password identifies no individual. |
| `ip`, `forwardedFor` | The peer's address and any `X-Forwarded-For` header. Behind a proxy, `ip` identifies the proxy. The caller can supply the header. |
| `status`, `logID` | HTTP status for a change and the ID that links an event to its `request completed` line. |

| Events | Details |
| --- | --- |
| `login.password`, `login.sso`, `logout` | Session activity. SSO events can include the received `groups` and a rejection `reason`. |
| `login.basic`, `login.apikey` | Failed authentication attempts. The attempt that triggers a block has `blocked=true`. |
| `build.run`, `build.abort`, `build.start`, `build.flush` | Job and build IDs when known. A run records declared parameter names in `params` and counts unknown names in `ignoredParams`. Scheduled runs have `trigger=interval`. |
| `job.create`, `job.edit`, `job.delete`, `job.set_active` | Job name and, for the switch, `active`. On a failed creation, `fileCreated=true` means the file was written. |
| `settings.change`, `settings.import` | Submitted limits, `passwordChange` and `endedSessions` for password changes, or the `applied` settings for imports. Offline imports include `via` and `file`. |
| `group.create`, `group.change`, `group.delete`, `group.nogroup.set`, `group.nogroup.delete` | Group name where applicable, plus scopes and job selection when set. |
| `key.create`, `key.change`, `key.revoke`, `access.revoke` | Key ID, previous and new permissions on edits, or the person and counts of sessions ended and keys revoked. |
| `server.update`, `server.abort_builds` | Version change (`from`, `to`) or a request to abort running builds during shutdown. |

The audit log omits passwords, tokens and run parameter values. String
values longer than 1024 bytes are truncated. Lists of names stay valid
JSON, with counts such as `groupsOmitted` for entries left out. A handler
panic records `status=500` and `panic=true`.

For reads, look for `request completed` in the server logs. Edits made
directly to job files on disk have no audit event. For diagnostics, use
`--debug` for verbose stderr output or `--trace` to write `/tmp/wakeci.log`.
Each start with `--trace` truncates that file.
