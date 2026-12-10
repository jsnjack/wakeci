# Analytics: build stats, request stats, the analytics page and job insights

Read this before changing what wakeci records about builds or requests, the
analytics page (`/analytics`, and its API usage tab `/analytics/usage`), a
job's Insights tab (`/job/{name}/insights`), or their API routes and MCP
tools.

## Two sources

- **Build stats** (`stats.go`): one small record per build in the
  `buildstats` bucket, kept for 400 days (`statsRetention`), long after
  cleanup has deleted the build's history entry. The analytics page reads
  only these.
- **Build history**: the `history` bucket, which keeps the last
  `buildHistorySize` builds of all jobs (200 by default) with every task's
  status and duration. Job insights read it, so they reach back only as far
  as the history does; the page says how many of the job's builds that is.

Records are per build, not daily totals: percentiles stay exact, a request
can filter by job, trigger and access when it reads them, and writing the
same record twice changes nothing, which keeps the write path and the
backfill simple. A record is about 250 bytes.

## What a record holds

`buildStats`: ID, job, status, `queuedAt` (when `CreateBuild` made it),
`takenAt` (when the queue gave it a slot), `startedAt`, duration, `ended`,
`trigger` and `failedTask` (the main task that stopped it).

- **Written with the history entry.** `Build.records` builds the history
  entry, the stats record and the queue record from one locked read, and
  `BroadcastUpdate` saves them in one transaction, so they never disagree. A
  new measure goes there; older records won't have it.
- **`takenAt`** is set at the start of `Build.Start`, which `Queue.Take`
  and `TakeNow` run as they give the build a slot; not in `Take` itself,
  which would take the build's mutex inside the queue's. `startedAt` comes
  later, once the build's on_pending tasks ended, so the queue wait,
  `takenAt − queuedAt`, no longer counts those tasks. Records from before
  wakeci recorded `takenAt` have none, and their wait is
  `startedAt − queuedAt`, on_pending tasks included (`buildStats.wait`). A
  build that ran when wakeci stopped keeps it in its started record
  (`startedBuild`).
- **`ended`** is set by `setDuration`, once the on_* and finally tasks ran.
  The status turns final before that, with a duration of 0, so durations
  only count from ended records.
- **`trigger`** is who started the build: `interval` (cron, `Job.Run`),
  `password` (the password, in a session or Basic auth), `sso` with the
  email, or `apikey` with the key's ID and its creator. `HandleRunJob` reads
  it from the request's `requestInfo` (`triggerOf`), which the auth
  middleware filled, so MCP's `run_job` counts as its key. Builds from before
  wakeci recorded it have none, shown as `unknown`.
- **Restarts.** A queued build keeps `queuedAt` and `trigger` in its queue
  record (`queuedBuild`). A build that ran when wakeci stopped is aborted in
  its record too (`markStatsAborted`, from `markStaleBuildsAborted`), keeping
  its trigger.
- **Backfill.** At startup, after `MarkInterruptedBuilds`,
  `BackfillBuildStats` makes a record for every build in the history that has
  none, with the failed task's name from the build plan. It runs on every
  start, so builds that ended under an older version after a downgrade are
  counted too. Builds that never started have no day to count on and are
  skipped.
- **Pruning.** The cleaner (`Cleaner.Clean`, every 15 minutes) deletes
  records older than `statsRetention`. Records are in the order builds were
  created, so it stops at the first newer one.

## The analytics page

`GET /api/analytics/?days=&job=&trigger=&existing=` (`HandleAnalytics`,
`computeAnalytics`) answers everything the page shows for 1 to 365 days, the
last one today:

- **Days are the server's** (`time.Local`), like the API keys' usage. A build
  counts on the day it was queued, or started for backfilled builds.
- **Success rate** is finished builds among finished, failed and timed out
  ones. Aborted builds are left out: a person or a restart stopped them.
- **Each day's rate, duration and wait cover the 7 days up to it**
  (`rollingDays`), so they don't jump at weekends. Duration counts finished
  builds that ended; wait is from queued until the build got a slot
  (`buildStats.wait`).
- **The previous period** (as many days before the range) is compared only
  if the stats reach back to its start: `previousSuccessRate`, and
  `previousDuration` and `previousWait` for all jobs and in each job; zero
  (count 0) when they can't be compared.
- **Each job's `trend`** is its duration and wait over the range, at most 30
  points (`maxTrendPoints`), so the page can draw every job's sparkline from
  one answer: a point every `trendStep` days (the range's days over 30,
  rounded up), the last one today, each covering the `trendWindow` days up
  to it (7, or the step if longer, so no build falls between points). 30
  days give a point a day over 7 days, like the charts; 365 give 29 points
  of 13 days. Every job of the answer has every point, empty where it had no
  builds. The records are read from the first point's window.
- **`concurrency`**: each job has the `concurrency` of its job file, from
  its entry in the jobs bucket (`putJobConcurrency` in `RegisterJob`, which
  the jobs list reads too), 0 if not set, so a job's wait can be read
  against it.
- **Deleted jobs**: stats outlive jobs, so each job says whether its file
  still `exists` (it is in the jobs bucket), and `existing=true` counts only
  the builds of jobs that exist, in every total. Without it the answer
  includes deleted jobs, as before, for API and MCP clients.
- **`failing`**, in each job of the answer, is set when the job's last
  build that wasn't aborted failed or timed out; aborted builds don't end
  the streak. The page doesn't show it: with deleted and test jobs, whose
  stats outlive them, the list grew long; the jobs table shows each job's
  last builds instead. MCP's `analytics` tool reports it.
- **Reading**: in a read transaction, from the newest record back until one
  is older than the range by more than `statsOrderSlack` (2 days), since a
  build may wait in the queue and backfilled records are ordered by start.

The page keeps every choice in the address, so a reload or a shared link
shows the same page: `days`, `job`, `trigger`, `deleted` (builds of deleted
jobs count; otherwise the page sends `existing=true`), `chart` (the job of
the Speed charts), and the jobs table's `sort` and `search`. The table's
search only hides rows whose name lacks one of the typed words: it fetches
nothing, and the build time shares stay those of all jobs. The Speed charts
show one job, from a request of their own: the one filtered to, the one
picked, or the one with the most build time, since jobs of seconds and of
hours make a median of all of them say little. The jobs table gives every
job's duration on one screen instead: the median and p95, a sparkline of
`trend` (a click shows the job in the charts), the change against the
period before, and the p95 wait, which opens the job in the charts,
where the queue wait chart names its `concurrency` if set. A success rate under 90% gets an amber pill, under 75% a red
one (`RATE_WARN`, `RATE_BAD`, on the whole percent shown), so the jobs
that need attention stand out and the rest stay plain.

The page is in sections: tiles (builds, success rate, median duration, p95
queue wait, each with its change and a sparkline from zero), builds per
day, Reliability (success rate), Speed, Jobs, and
Activity (when builds start, who starts them, and the people and API keys).
A change is shown only if both periods have at least 5 measures
(`MIN_COMPARED`), so it isn't that of two builds.

Loading: until the first answer comes, the analytics, API usage and
Insights pages show the shape of their tiles and charts
(`AnalyticsLoading`), or a Try again button if it failed. A later answer
the user asked for (filters, range) dims the old numbers under a bar below
the filters; a refresh for builds that ended or a reconnection doesn't, so
a busy server doesn't make the page flicker. The analytics page keeps its
last 8 answers in memory and shows one at once when the filters go back to
it, while it asks again; they go with the page, and with a reconnection,
whose access may differ. The jobs table draws the first 25 rows
(`JOBS_SHOWN`) until "Show all" or a search: each row is about a hundred
elements, and with 80 jobs the table took 220 ms of the first render.

## Job insights

`GET /api/job/{name}/insights?builds=` (`HandleJobInsights`,
`computeInsights`) reads the job's last builds from the history, 40 unless
asked for 1 to 500, leaving out builds still in the queue. Task names come
from each build's plan (`getBuildConfig`), read after the transaction.

- **Tasks** are the main tasks by name, in the order of the last build: runs,
  failures, skips, duration of finished runs, share of the builds' time
  (API only: the page leaves it out, as a share of summed durations was
  hard to read), and the change of the median of the last 10 finished runs
  against the runs before (needs 15).
- **Flaky**: a failed or timed out build whose next build with the same
  parameters, aborted ones left out, finished.
- **Time to fix**: from the start of the first build of a failing streak to
  the end of the finished build after it. While the last builds still fail,
  the page says so and names the first build of that streak, next to the
  median of earlier fixes if there are any.
- **Parameters** with more than one value, each value with its success rate.

## Who sees what

- Totals are computed only from the jobs the caller may read
  (`Access.Reads` while reading), not filtered afterwards, so someone limited
  to some jobs can't work out the others from the totals.
- Everyone sees trigger kinds. Who started builds (`people`: emails and API
  key names) is filled only for those who may see how people use wakeci
  (`Access.SeesUsage`): the admin password and `write`, also a `write` key.
  The feed doesn't show who started a build, but `write` runs commands on
  the server as wakeci and can read the database these come from anyway.
- Both routes need the `read` scope and are in both routers; insights also
  check the job (`jobFromName`). `/api/analytics/` is open to anyone with
  `read` on some job, like the feed, so it is listed as open in
  `TestEveryAPIRouteChecksAccess`. They change nothing, so they aren't
  audited. MCP has them as `analytics` and `job_insights`.

## Request stats

`request_stats.go` counts how people and programs use wakeci: every HTTP
request, and every MCP tool call, by day, how it came in (`via`), route or
tool, who made it and outcome, with its time in buckets. It answers "is the
web UI, the REST API or MCP used, which routes and tools, how fast, and how
often do they fail".

- **Counted in `LogMi`**, which already has the status and the time, so the
  request line and the stats agree. The line gets `via`, `route` and, for
  MCP, `tool`.
- **`via` comes from the credentials sent, right or wrong**: a session
  cookie is `web`, Basic auth `basic`, an API key `key`, an API key on
  `/mcp` `mcp`, nothing `none`. So a refused request still counts where it
  was aimed. Who made it (`triggerOf`) is known only once the auth
  middleware accepted the credentials.
- **The route is the chi pattern** (`GET /api/build/{id}`), found with
  `Routes.Find` because `AuthMi` refuses requests before chi has matched
  them. An empty route is a path no route matches; on the key router that
  includes routes keys can't use. The web UI's files and pages (`/*`) aren't
  counted.
- **MCP**: `addTool` wraps every tool, so each call counts once by name, with
  the outcome of the API call that failed in it (`mcpAPIError`); the API
  calls a tool makes aren't counted again (`mcpCallKey`), but their request
  lines name the tool. The request to `/mcp` counts as a request too. A call
  the SDK turns down for its arguments never reaches the wrapper.
- **A client can't grow them.** Every part of a row comes from a fixed set:
  route patterns (never raw paths), the five ways in, the four outcomes,
  registered tools, and people whose credentials were accepted. Keep it so
  when adding a dimension: a value a client makes up must not become a row.
- **Outcomes**: `success` below 400, `refused` 401, 403 or 429,
  `clientError` other 4xx, `serverError` 5xx.
- **Times** go into buckets (`requestTimeBounds`), each bound at most twice
  the last, so p50 and p95 are estimates; the slowest is exact. WebSockets
  and reads with `wait` count but their time doesn't, as it measures the
  build.
- **Saved once a minute** (`startRequestStatsFlusher`) and when wakeci
  stops, into `requeststats`, one record per day; a crash loses at most a
  minute. The read merges the counts not saved yet. The cleaner deletes days
  older than `requestStatsRetention` (400 days, like build stats).
- **Only `write` and the admin password** read them
  (`GET /api/analytics/requests`, `requireAccess(ScopeWrite, nil)`), for the
  reason above: they show how every person and key uses wakeci. The route
  isn't in the key router, so keys and MCP can't. `via` and `who` filter the answer; `interfaces` ignores
  `via` and `people` ignores `who`, so the page's pickers keep their
  choices.

## Frontend

`AnalyticsView.vue`, `UsageView.vue` (with `UsageTable.vue`; the tabs are
`AnalyticsTabs.vue`, shown with `write`) and `JobInsightsView.vue`, with
`analytics.js` for formatting. The charts are small SVG components in `components/charts/`, not
a chart library, which would be the largest chunk under Vite's 500 kB limit.
They take their width from their element (`chartWidth.js`), so text keeps
its size on a phone. Colours are in `assets/charts.css`; failures are also
hatched, outcome strips also use height (short finished, full failed), and
every chart has a legend and a tooltip per mark (`<title>`), so colour
never carries meaning alone.

The three pages share their parts:

- **`StatTile`**: a measure, a line under it, its change (`DeltaChip`) and
  a `SparkLine`. Sparklines start at zero unless given `min`, so a change
  of two seconds doesn't look like a cliff.
- **`DeltaChip`**: a change as "▲ 12%" or "▼ 2.1 pts", green or red by
  whether the measure is better higher, with the arrow and the words
  carrying the meaning too.
- **`BarList`**: ranked rows, the name and the count on one line, a line
  under it (an API key's ID and creator), and the bar
  across the row. The rows share one grid, so counts line up and never
  wrap. A name gets the row's width, so a long API key name stays whole;
  `limit` shows that many rows and a "Show all" button. Its `bar` slot
  takes another bar, such as `OutcomeBar`'s outcomes.
- **`charts.css`** also holds the pages' layout under `.analytics-page`:
  `section`, `section-title`, `card`, `tiles` and `pair`. Cards are BeerCSS
  `article`s with `padding no-margin`: BeerCSS drops a card's padding when
  a child has a margin class, and adds a top margin to an `article` that
  follows another element.

Every choice is in the address (`queryState.js`): a page lists its fields
with a key, a default and a parser, reads them in `created`, and writes
them with `router.replace` when one changes, leaving defaults out. Vue
Router keeps the component when only the query changes (the top bar's
Analytics link, the tabs, Back), so each page also reads it again in its
own `beforeRouteUpdate`: Vue Router reads that guard on the component
only, not from a mixin. Pages watch their fetch parameters from `mounted`,
after the first read, so a page fetches once when it opens. The API usage
page keeps `days`, `via`, `who`, and each table's sort and search
(`routesSort`, `routesSearch`, `toolsSort`, `toolsSearch`); job insights
keep `builds` and the parameter shown (`param`).

The builds' pages subscribe to `build:update:` and fetch again, at most every few
seconds, when a build ends (final status and a duration), and when the
WebSocket reconnects.
