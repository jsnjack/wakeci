# wakeci

wakeci is a self-hosted CI server that runs YAML jobs with Bash on Linux and streams task logs to your browser.

![The Builds page lists each build with its job, parameters, status and run time](screenshots/feed.png)

| A failed build | Jobs |
| --- | --- |
| ![A failed build opens at the end of the failed task's log, with every step and its status beside it](screenshots/build.png) | ![The Jobs page groups the jobs and shows each one's last build, recent builds and schedule](screenshots/jobs.png) |

## Start wakeci

The [Linux x86-64 release](https://github.com/jsnjack/wakeci/releases/latest)
includes the server and web UI in one binary. Jobs run on that host and
need Bash plus any tools they call. This walkthrough uses `curl` to
download wakeci and `tee` in the example job.

wakeci listens on all interfaces. Keep port 8081 private until you've changed
the default password. Run these commands in an empty directory as the user
who will run the jobs.

```bash
curl -fsSL https://github.com/jsnjack/wakeci/releases/latest/download/wakeci -o wakeci
chmod +x wakeci
cat > Wakefile.yaml <<'YAML'
jobdir: ./jobs
workdir: ./data
YAML
./wakeci
```

Open [localhost:8081](http://localhost:8081), sign in with `admin`, then
set a new password under **Settings → Admin password** and select **Save**.

## Run a job

Save this as `jobs/release-info.yaml` in the same directory. wakeci creates
`jobs/` at startup and watches it for changes. The filename gives the job
its name.

```yaml
desc: Record the release version and build number
params:
  - VERSION: "1.0.0"
tasks:
  - name: Write the version file
    run: printf 'Version %s (build %s)\n' "$VERSION" "$WAKE_BUILD_ID" > version.txt
  - name: Show the version in the log and build summary
    run: tee "$WAKE_SUMMARY" < version.txt
artifacts:
  - version.txt
```

1. Open **Jobs** and select **Run** next to `release-info`.
2. Set `VERSION` or keep the default, then select **Run**.
3. Open the build from **Builds**. For the first build with the defaults,
   **Summary** should show `Version 1.0.0 (build 1)`. Open `version.txt`
   under **Artifacts** to see the same text.

Each task starts in the same build workspace, so the second task can read
the first task's file. To schedule a daily build, add `interval: "@daily"`
at the top level. See **Help → Job syntax** or the
[annotated job file](src/backend/job.yaml) for
timeouts, secrets, shared tasks and cleanup hooks.

While a build runs, its page keeps the newest log line in sight. A build
with many steps lists them beside its log, or in a box in the corner on a
narrow screen; select a step to open its log.

Search **Builds** for `+name:release-info +status:failed` to find failed
builds of this job. Open **Insights** from a job's menu on **Jobs** to see which tasks fail,
or use [Analytics](docs/analytics.md) to compare build times across jobs.

## Start a build with curl

In **API keys**, select **New API key** and create a key with both `read`
and `run` for `release-info`.
Copy the token when it appears. In a second terminal, run this Bash
snippet and paste the token at the prompt.

```bash
(
  read -rsp 'API key: ' key
  echo
  base=http://localhost:8081
  auth="Authorization: Bearer $key"
  id=$(curl -fsS -H @- -d VERSION=1.1.0 "$base/api/job/release-info/run" <<<"$auth") &&
    curl -fsS -H @- "$base/api/build/$id/summary?wait=30" <<<"$auth"
)
```

The first request returns a build ID. The second waits up to 30 seconds
and returns the current status, summary, artifacts and the last lines of
any failed tasks' logs. For longer builds, repeat the summary request with
the same ID.

- **Help → REST API** (`/docs/api/`) documents each route and its scope.
  The server also serves Markdown at `/llms-full.txt` and OpenAPI 2.0 at
  `/docs/swagger.json`.
- **Help → MCP** shows how to connect an agent to `/mcp` with an API key.
  The server lists the tools at `/docs/mcp.json` and serves the
  [agent guide](src/backend/llms.txt) at `/llms.txt` and the job syntax at
  `/docs/job.yaml`, so an agent can write jobs too.

## Configuration and storage

wakeci reads `Wakefile.yaml` at startup. Use `--config` to select another file.
Relative paths start in the directory where you launch wakeci.

| Setting | Default | Purpose |
| --- | --- | --- |
| `jobdir` | `./` | Every `*.yaml` file here can be opened as a job. Keep the server config and secrets outside this directory. |
| `workdir` | `./wakeci` | Holds `wakeci.db`, workspaces in `workspace/`, and logs and artifacts in `wakespace/`. The example uses `./data` because `./wakeci` is the binary. |
| `secretsfile` | Unset | Path to a YAML map of names to values. Jobs can reference `{{ secrets.NAME }}`. |
| `timezone` | Server local time | Default time zone for job schedules, such as `Europe/Amsterdam`. |
| `port`, `hostname` | `8081`, unset | Set `port: 443` and a hostname for automatic HTTPS and HTTP redirects on port 80. |
| `sso.idpmetadata` | Unset | Path to the identity provider's SAML metadata. Configure [SSO groups](docs/administration.md#set-up-saml-single-sign-on) to allow sign-in. |
| `draintimeout` | `30m` | Time to let running builds finish during shutdown before aborting them. Queued builds survive a restart. |

Change concurrency, build retention and API key limits in
[Settings](docs/settings.md) without restarting. Only give `write` to people
and tools you trust to run commands as the server user. It covers all jobs.

See the [administration guide](docs/administration.md) for SAML single
sign-on, revoking access, settings imports and the audit log. For systemd,
adapt the [example unit](config/wakeci.service) and review how
[restarts, updates and backups](docs/restart.md) work.

## Build from source

Use GNU Make, Go 1.26 or later, and npm with Node.js 22.x (at least 22.18)
or Node.js 24.11 or later. Run these commands from the repository root.

```bash
npm ci --prefix src/frontend
make build
```

The binary is `bin/wakeci`. Run `./bin/wakeci` from the repository root to
use the [development configuration](Wakefile.yaml), which puts jobs and
build data in `./workdir`. Run `./bin/wakeci --help` for the server flags.

| Command | What it does |
| --- | --- |
| `make run` | Starts Vite on [localhost:8080](http://localhost:8080) and the backend on port 8081. Requires `entr`. |
| `make test` | Runs the Go tests. Run `make build` first to generate the embedded files. |
| `make testprod` | Builds wakeci and runs Playwright in headless Google Chrome against isolated servers. |
| `make testprod E2E_ARGS="e2e/feed.spec.js"` | Runs only the feed tests. |
| `make testreport` | Opens the latest Playwright HTML report. |
| `make check` | Formats Go code, builds, runs tests and checks both codebases. Requires `goimports`, `golangci-lint` and Chrome. |
