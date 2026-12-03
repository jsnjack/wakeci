package main

import (
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	bolt "go.etcd.io/bbolt"
)

func TestPercentiles(t *testing.T) {
	s := time.Second
	if got := percentiles([]time.Duration{4 * s, 1 * s, 3 * s, 2 * s, 5 * s}); got != (Percentiles{Count: 5, P50: 3 * s, P95: 4800 * time.Millisecond}) {
		t.Errorf("five values: %+v", got)
	}
	if got := percentiles([]time.Duration{7 * s}); got != (Percentiles{Count: 1, P50: 7 * s, P95: 7 * s}) {
		t.Errorf("one value: %+v", got)
	}
	if got := percentiles(nil); got != (Percentiles{}) {
		t.Errorf("no values: %+v", got)
	}
}

func TestFailingStreak(t *testing.T) {
	builds := []*buildStats{
		{ID: 1, Status: StatusFinished},
		{ID: 2, Status: StatusFailed, FailedTask: "Test"},
		// A person stopped it; the streak goes on
		{ID: 3, Status: StatusAborted},
		{ID: 4, Status: StatusTimedOut, FailedTask: "Deploy"},
	}
	got := failingStreak(builds)
	if got == nil || got.Builds != 2 || got.First.ID != 2 || got.Last.ID != 4 || got.Last.FailedTask != "Deploy" {
		t.Errorf("streak = %+v, want builds 2 to 4", got)
	}
	if got := failingStreak(append(builds, &buildStats{ID: 5, Status: StatusFinished})); got != nil {
		t.Errorf("streak after a finished build = %+v, want none", got)
	}
	if got := failingStreak([]*buildStats{{ID: 1, Status: StatusAborted}}); got != nil {
		t.Errorf("only aborted = %+v, want none", got)
	}
}

// analyticsTestRecords are builds around a week that ends on Thursday
// 2026-11-12 in a zone two hours ahead of UTC
func analyticsTestRecords(loc *time.Location) []*buildStats {
	at := func(day, hour, minute int) time.Time { return time.Date(2026, 11, day, hour, minute, 0, 0, loc) }
	at10 := func(month time.Month, day int) time.Time { return time.Date(2026, month, day, 12, 0, 0, 0, loc) }
	return []*buildStats{
		{ID: 1, Job: "a", Status: StatusFinished, QueuedAt: at(12, 9, 0), StartedAt: at(12, 9, 1), Duration: 10 * time.Minute, Ended: true,
			Trigger: buildTrigger{Kind: TriggerAPIKey, User: "sam@example.com", APIKey: "k1"}},
		{ID: 2, Job: "a", Status: StatusFailed, QueuedAt: at(12, 10, 0), StartedAt: at(12, 10, 0).Add(30 * time.Second), Duration: 2 * time.Minute, Ended: true,
			FailedTask: "Test", Trigger: buildTrigger{Kind: TriggerSSO, User: "sam@example.com"}},
		{ID: 3, Job: "a", Status: StatusAborted, QueuedAt: at(12, 11, 0), Ended: true, Trigger: buildTrigger{Kind: TriggerPassword}},
		{ID: 4, Job: "b", Status: StatusTimedOut, StartedAt: at(11, 23, 30), Duration: time.Hour, Ended: true, Trigger: buildTrigger{Kind: TriggerInterval}},
		// 22:30 UTC the day before, which is the range's first day here
		{ID: 5, Job: "b", Status: StatusFinished, StartedAt: time.Date(2026, 11, 5, 22, 30, 0, 0, time.UTC), Duration: 20 * time.Minute, Ended: true},
		// In the first day's rolling window and the days before the range
		{ID: 6, Job: "a", Status: StatusFinished, StartedAt: at10(11, 1), Duration: time.Minute, Ended: true},
		{ID: 7, Job: "a", Status: StatusFailed, StartedAt: at10(10, 31), Duration: time.Minute, Ended: true},
		// Not over yet
		{ID: 8, Job: "b", Status: StatusRunning, QueuedAt: at(12, 12, 0)},
		// Finished, but its finally tasks still run: no duration yet
		{ID: 9, Job: "a", Status: StatusFinished, StartedAt: at(12, 12, 0)},
		// Before everything the range needs
		{ID: 10, Job: "c", Status: StatusFinished, StartedAt: at10(10, 1), Duration: time.Minute, Ended: true},
	}
}

func TestComputeAnalytics(t *testing.T) {
	loc := time.FixedZone("UTC+2", 2*3600)
	now := time.Date(2026, 11, 12, 15, 0, 0, 0, loc)
	since := time.Date(2026, 10, 1, 0, 0, 0, 0, loc)
	data := computeAnalytics(analyticsTestRecords(loc), analyticsQuery{days: 7}, now, since, true, nil)

	if data.From != "2026-11-06" || data.Today != "2026-11-12" || len(data.ByDay) != 7 {
		t.Fatalf("range %s to %s, %d days", data.From, data.Today, len(data.ByDay))
	}
	totals := data.Totals
	if totals.Builds != 6 || totals.Finished != 3 || totals.Failed != 1 || totals.TimedOut != 1 || totals.Aborted != 1 {
		t.Errorf("totals = %+v, want 6 builds: 3 finished and one each failed, timed out, aborted", totals.StatusCounts)
	}
	if totals.SuccessRate == nil || *totals.SuccessRate != 0.6 {
		t.Errorf("success rate = %v, want 3 of 5 (aborted left out)", totals.SuccessRate)
	}
	if totals.Duration != (Percentiles{Count: 2, P50: 15 * time.Minute, P95: 19*time.Minute + 30*time.Second}) {
		t.Errorf("duration = %+v, want the two finished builds that ended", totals.Duration)
	}
	if totals.Wait != (Percentiles{Count: 2, P50: 45 * time.Second, P95: 58500 * time.Millisecond}) {
		t.Errorf("wait = %+v, want those with a queue time", totals.Wait)
	}
	if data.PreviousSuccessRate == nil || *data.PreviousSuccessRate != 0.5 {
		t.Errorf("previous success rate = %v, want 1 of 2", data.PreviousSuccessRate)
	}

	first, last := data.ByDay[0], data.ByDay[6]
	if first.Day != "2026-11-06" || first.Finished != 1 || first.Failed != 0 {
		t.Errorf("first day = %+v, want the build at 00:30 local", first)
	}
	// Its window has builds 7, 6 and 5
	if first.Rate == nil || *first.Rate != 2.0/3 {
		t.Errorf("first day's rolling rate = %v, want 2 of 3", first.Rate)
	}
	if last.Finished != 2 || last.Failed != 1 || last.Aborted != 1 || data.ByDay[5].TimedOut != 1 {
		t.Errorf("last days = %+v %+v", data.ByDay[5], last)
	}

	// Monday first: Wednesday is 2, Thursday 3, Friday 4
	if data.Starts[3][9] != 1 || data.Starts[3][10] != 1 || data.Starts[4][0] != 1 || data.Starts[2][23] != 1 {
		t.Errorf("starts = %v", data.Starts)
	}

	wantTriggers := []TriggerCount{{TriggerUnknown, 2}, {TriggerInterval, 1}, {TriggerPassword, 1}, {TriggerSSO, 1}, {TriggerAPIKey, 1}}
	if !equalJSON(data.Triggers, wantTriggers) {
		t.Errorf("triggers = %+v, want %+v", data.Triggers, wantTriggers)
	}
	wantPeople := []PersonCount{{Kind: TriggerSSO, User: "sam@example.com", Builds: 1}, {Kind: TriggerAPIKey, User: "sam@example.com", APIKey: "k1", Builds: 1}}
	if !data.ShowsPeople || !equalJSON(data.People, wantPeople) {
		t.Errorf("people = %+v, want %+v", data.People, wantPeople)
	}

	if len(data.Jobs) != 2 || data.Jobs[0].Name != "b" || data.Jobs[1].Name != "a" {
		t.Fatalf("jobs = %+v, want b (50%%) before a (67%%)", data.Jobs)
	}
	a, b := data.Jobs[1], data.Jobs[0]
	if a.Builds != 4 || a.BuildTime != 12*time.Minute || a.Failing != nil || len(a.Recent) != 4 || a.Recent[0].ID != 1 {
		t.Errorf("job a = %+v", a)
	}
	if b.Failing == nil || b.Failing.Builds != 1 || b.Failing.Last.ID != 4 {
		t.Errorf("job b failing = %+v, want build 4", b.Failing)
	}

	// Without the admin, no one is named
	hidden := computeAnalytics(analyticsTestRecords(loc), analyticsQuery{days: 7}, now, since, false, nil)
	if hidden.ShowsPeople || len(hidden.People) != 0 || len(hidden.Triggers) != 5 {
		t.Errorf("without the admin: people %+v, triggers %+v", hidden.People, hidden.Triggers)
	}
	// Stats that start within the days before the range can't be compared
	late := computeAnalytics(analyticsTestRecords(loc), analyticsQuery{days: 7}, now, time.Date(2026, 11, 3, 0, 0, 0, 0, loc), false, nil)
	if late.PreviousSuccessRate != nil {
		t.Errorf("previous rate with stats since Nov 3 = %v, want null", *late.PreviousSuccessRate)
	}
}

func TestComputeAnalyticsFilters(t *testing.T) {
	loc := time.FixedZone("UTC+2", 2*3600)
	now := time.Date(2026, 11, 12, 15, 0, 0, 0, loc)
	tests := []struct {
		q    analyticsQuery
		want int
	}{
		{analyticsQuery{days: 7, job: "b"}, 2},
		{analyticsQuery{days: 7, trigger: TriggerUnknown}, 2},
		{analyticsQuery{days: 7, trigger: TriggerSSO}, 1},
		{analyticsQuery{days: 1}, 4},
		{analyticsQuery{days: 90}, 9},
	}
	for _, tt := range tests {
		if got := computeAnalytics(analyticsTestRecords(loc), tt.q, now, time.Time{}, false, nil).Totals.Builds; got != tt.want {
			t.Errorf("%+v: %d builds, want %d", tt.q, got, tt.want)
		}
	}
}

func TestComputeAnalyticsRecentBuilds(t *testing.T) {
	now := time.Date(2026, 11, 12, 15, 0, 0, 0, time.UTC)
	var records []*buildStats
	for id := 1; id <= 25; id++ {
		records = append(records, &buildStats{ID: id, Job: "a", Status: StatusFinished, StartedAt: now.Add(time.Duration(id-30) * time.Minute)})
	}
	recent := computeAnalytics(records, analyticsQuery{days: 1}, now, time.Time{}, false, nil).Jobs[0].Recent
	if len(recent) != 20 || recent[0].ID != 6 || recent[19].ID != 25 {
		t.Errorf("recent = %d builds from %d, want the last 20, oldest first", len(recent), recent[0].ID)
	}
}

// A day of the range is a calendar day, also across a change of the clocks
func TestAnalyticsDaysAcrossSummerTime(t *testing.T) {
	loc, err := time.LoadLocation("Europe/Amsterdam")
	if err != nil {
		t.Skipf("no time zone data: %v", err)
	}
	// The clocks went back on 2026-10-25
	now := time.Date(2026, 10, 27, 12, 0, 0, 0, loc)
	records := []*buildStats{
		{ID: 1, Job: "a", Status: StatusFinished, StartedAt: time.Date(2026, 10, 25, 23, 30, 0, 0, loc)},
		{ID: 2, Job: "a", Status: StatusFinished, StartedAt: time.Date(2026, 10, 26, 0, 30, 0, 0, loc)},
	}
	days := computeAnalytics(records, analyticsQuery{days: 3}, now, time.Time{}, false, nil).ByDay
	if days[0].Day != "2026-10-25" || days[0].Finished != 1 || days[1].Finished != 1 {
		t.Errorf("days = %+v, want one build on each of Oct 25 and 26", days)
	}
}

func equalJSON(a, b any) bool {
	x, _ := json.Marshal(a)
	y, _ := json.Marshal(b)
	return string(x) == string(y)
}

func TestAnalyticsQuery(t *testing.T) {
	for _, bad := range []string{"days=0", "days=366", "days=x", "trigger=robot"} {
		values, _ := url.ParseQuery(bad)
		if _, err := analyticsQueryFrom(values); err == nil {
			t.Errorf("%s: no error", bad)
		}
	}
	values, _ := url.ParseQuery("days=90&job=deploy&trigger=apikey")
	if q, err := analyticsQueryFrom(values); err != nil || q != (analyticsQuery{days: 90, job: "deploy", trigger: TriggerAPIKey}) {
		t.Errorf("query = %+v, %v", q, err)
	}
	if q, _ := analyticsQueryFrom(url.Values{}); q.days != defaultAnalyticsDays {
		t.Errorf("default days = %d", q.days)
	}
}

// The analytics count only the jobs the caller may read, and only the admin
// sees who started builds
func TestAnalyticsAPI(t *testing.T) {
	router := newAPIKeyTestEnv(t)
	token := createTestKey(t, url.Values{"name": {"ci-bot"}, "scope": {"read"}, "job": {"deploy"}})
	keyID := strings.Split(token, "_")[1]
	now := time.Now()
	putTestStats(t,
		&buildStats{ID: 10, Job: "deploy", Status: StatusFinished, QueuedAt: now.Add(-2 * time.Hour), Ended: true,
			Trigger: buildTrigger{Kind: TriggerAPIKey, APIKey: keyID}},
		&buildStats{ID: 11, Job: "nightly", Status: StatusFailed, QueuedAt: now.Add(-time.Hour), Ended: true,
			Trigger: buildTrigger{Kind: TriggerSSO, User: "sam@example.com"}},
		// Older than the 30 days asked for, and than the slack past them
		&buildStats{ID: 9, Job: "deploy", Status: StatusFinished, QueuedAt: now.AddDate(0, 0, -40), Ended: true},
	)
	addTestGroup(t, "Deployers", Grant{Scopes: []string{ScopeRead}, Jobs: []string{"deploy"}})

	get := func(t *testing.T, rec interface {
		Result() *http.Response
	}) AnalyticsData {
		t.Helper()
		resp := rec.Result()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status %d", resp.StatusCode)
		}
		var data AnalyticsData
		if err := json.NewDecoder(resp.Body).Decode(&data); err != nil {
			t.Fatalf("decode: %v", err)
		}
		return data
	}
	jobs := func(data AnalyticsData) []string {
		var names []string
		for _, job := range data.Jobs {
			names = append(names, job.Name)
		}
		return names
	}

	admin := get(t, adminRequest("GET", "/api/analytics/?days=30", nil))
	if admin.Totals.Builds != 2 || len(admin.Jobs) != 2 || !admin.ShowsPeople || admin.Since == nil {
		t.Errorf("admin: %d builds, jobs %v, people shown %t", admin.Totals.Builds, jobs(admin), admin.ShowsPeople)
	}
	var keyName string
	for _, person := range admin.People {
		if person.APIKey == keyID {
			keyName = person.KeyName
		}
	}
	if keyName != "ci-bot" {
		t.Errorf("people = %+v, want the key by its name", admin.People)
	}

	deployer := get(t, apiCall("GET", "/api/analytics/", loginInGroups(t, "dee@example.com", "Deployers"), nil, nil))
	if names := jobs(deployer); len(names) != 1 || names[0] != "deploy" || deployer.Totals.Builds != 1 || deployer.ShowsPeople || len(deployer.People) != 0 {
		t.Errorf("single sign-on user: jobs %v, %d builds, people %+v", names, deployer.Totals.Builds, deployer.People)
	}

	// Write sees who started builds, like the admin password
	writer := get(t, apiCall("GET", "/api/analytics/?days=30", loginAs(t, "wes@example.com"), nil, nil))
	if writer.Totals.Builds != 2 || !writer.ShowsPeople || len(writer.People) == 0 {
		t.Errorf("single sign-on user with write: %d builds, people shown %t: %+v", writer.Totals.Builds, writer.ShowsPeople, writer.People)
	}

	key := get(t, keyRequest(router, "GET", "/api/analytics/?trigger=apikey", token, nil))
	if names := jobs(key); len(names) != 1 || names[0] != "deploy" || key.ShowsPeople {
		t.Errorf("API key: jobs %v", names)
	}

	// deploy gets a limit; nightly keeps its stats but is deleted
	deployFile := Config.JobDir + "deploy" + Config.jobsExt
	if err := os.WriteFile(deployFile, []byte("concurrency: 3\nconcurrency_key: releases\ntasks: []\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := RegisterJob(deployFile); err != nil {
		t.Fatal(err)
	}
	if err := DB.Update(func(tx *bolt.Tx) error {
		if err := tx.Bucket(JobsBucket).DeleteBucket([]byte("nightly")); err != nil {
			return err
		}
		return tx.Bucket(GlobalBucket).Put([]byte("concurrentBuilds"), IntToByte(4))
	}); err != nil {
		t.Fatal(err)
	}
	all := get(t, adminRequest("GET", "/api/analytics/?days=30", nil))
	if all.Slots != 4 || len(all.Jobs) != 2 {
		t.Errorf("slots %d, jobs %v; want the 4 slots of the settings and both jobs", all.Slots, jobs(all))
	}
	for _, job := range all.Jobs {
		if job.Exists != (job.Name == "deploy") {
			t.Errorf("job %s exists: %t", job.Name, job.Exists)
		}
		if job.Name == "deploy" && (job.Concurrency != 3 || job.ConcurrencyKey != "releases" || len(job.Trend) != 30) {
			t.Errorf("deploy = %+v, want its limit and 30 trend points", job)
		}
	}
	existing := get(t, adminRequest("GET", "/api/analytics/?days=30&existing=true", nil))
	if names := jobs(existing); len(names) != 1 || names[0] != "deploy" || existing.Totals.Builds != 1 {
		t.Errorf("existing: jobs %v, %d builds; want deploy's only", names, existing.Totals.Builds)
	}

	if rec := adminRequest("GET", "/api/analytics/?days=0", nil); rec.Code != http.StatusBadRequest {
		t.Errorf("days=0: %d", rec.Code)
	}
	runOnly := createTestKey(t, url.Values{"name": {"runner"}, "scope": {"run"}, "allJobs": {"true"}})
	if rec := keyRequest(router, "GET", "/api/analytics/", runOnly, nil); rec.Code != http.StatusForbidden {
		t.Errorf("key without read: %d, want 403", rec.Code)
	}
}

// finishedAt is a build of job that finished on day at noon, with duration
// and a wait of 10 seconds for a slot
func finishedAt(id int, job string, day time.Time, duration time.Duration) *buildStats {
	queued := time.Date(day.Year(), day.Month(), day.Day(), 12, 0, 0, 0, day.Location())
	return &buildStats{ID: id, Job: job, Status: StatusFinished, QueuedAt: queued, TakenAt: queued.Add(10 * time.Second),
		StartedAt: queued.Add(11 * time.Second), Duration: duration, Ended: true}
}

// Each job has a point a day over 30 days, each covering the 7 days up to
// it, and all jobs have all points
func TestAnalyticsTrend30Days(t *testing.T) {
	loc := time.FixedZone("UTC+2", 2*3600)
	now := time.Date(2026, 11, 12, 15, 0, 0, 0, loc)
	day := func(month time.Month, d int) time.Time { return time.Date(2026, month, d, 0, 0, 0, 0, loc) }
	records := []*buildStats{
		// In the first point's window, six days before the range
		finishedAt(1, "a", day(10, 8), time.Minute),
		// A day before that window
		finishedAt(2, "a", day(10, 7), 5*time.Minute),
		finishedAt(3, "a", day(11, 12), 3*time.Minute),
		finishedAt(4, "b", day(10, 20), 2*time.Minute),
	}
	data := computeAnalytics(records, analyticsQuery{days: 30}, now, time.Time{}, false, nil)
	if data.TrendStep != 1 || data.TrendWindow != 7 {
		t.Errorf("step %d, window %d; want 1 and 7", data.TrendStep, data.TrendWindow)
	}
	trends := map[string][]JobPoint{}
	for _, job := range data.Jobs {
		trends[job.Name] = job.Trend
	}
	a, b := trends["a"], trends["b"]
	if len(a) != 30 || len(b) != 30 {
		t.Fatalf("points: a %d, b %d; want 30 each", len(a), len(b))
	}
	if a[0].Day != "2026-10-14" || a[29].Day != "2026-11-12" {
		t.Errorf("days %s to %s, want the range's first day to today", a[0].Day, a[29].Day)
	}
	if a[0].Duration != (Percentiles{Count: 1, P50: time.Minute, P95: time.Minute}) || a[0].Wait != (Percentiles{Count: 1, P50: 10 * time.Second, P95: 10 * time.Second}) {
		t.Errorf("first point = %+v, want build 1 alone, waiting until its slot", a[0])
	}
	if a[1].Duration.Count != 0 || a[29].Duration.P50 != 3*time.Minute {
		t.Errorf("second point %+v, last %+v; want none, then build 3", a[1], a[29])
	}
	// Build 4 on Oct 20 is in the points of Oct 20 to 26
	if b[5].Duration.Count != 0 || b[6].Duration.Count != 1 || b[12].Duration.Count != 1 || b[13].Duration.Count != 0 || b[29].Duration.Count != 0 {
		t.Errorf("job b = %+v, want build 4 in the points of Oct 20 to 26", b)
	}
}

// Over 365 days a point covers 13 days, every 13 days, the first from the
// range's first day back
func TestAnalyticsTrend365Days(t *testing.T) {
	loc := time.FixedZone("UTC+2", 2*3600)
	now := time.Date(2026, 11, 12, 15, 0, 0, 0, loc)
	day := func(year int, month time.Month, d int) time.Time { return time.Date(year, month, d, 0, 0, 0, 0, loc) }
	q := analyticsQuery{days: 365}
	records := []*buildStats{
		// Twelve days before the range: the first point's window
		finishedAt(1, "a", day(2025, 11, 1), time.Minute),
		// Thirteen days before it: no point's
		finishedAt(2, "a", day(2025, 10, 31), time.Hour),
		finishedAt(3, "a", day(2026, 11, 1), 2*time.Minute),
	}
	if earliest := rangeOf(q, now).earliest(); earliest.After(day(2025, 11, 1)) {
		t.Errorf("records read from %v, want the first point's window", earliest)
	}
	data := computeAnalytics(records, q, now, time.Time{}, false, nil)
	if data.TrendStep != 13 || data.TrendWindow != 13 {
		t.Errorf("step %d, window %d; want 13 and 13", data.TrendStep, data.TrendWindow)
	}
	trend := data.Jobs[0].Trend
	if len(trend) != 29 || trend[0].Day != data.From || trend[27].Day != "2026-10-30" || trend[28].Day != "2026-11-12" {
		t.Fatalf("%d points from %s, then %s and %s", len(trend), trend[0].Day, trend[27].Day, trend[28].Day)
	}
	if trend[0].Duration != (Percentiles{Count: 1, P50: time.Minute, P95: time.Minute}) {
		t.Errorf("first point = %+v, want build 1 only", trend[0])
	}
	if trend[28].Duration.P50 != 2*time.Minute || trend[27].Duration.Count != 0 {
		t.Errorf("last points = %+v %+v, want build 3 in the last only", trend[27], trend[28])
	}
}

// Duration and wait compare with as many days before the range, for all
// jobs and each, only if the stats reach back to their start
func TestAnalyticsPreviousPeriod(t *testing.T) {
	loc := time.FixedZone("UTC+2", 2*3600)
	now := time.Date(2026, 11, 12, 15, 0, 0, 0, loc)
	day := func(d int) time.Time { return time.Date(2026, 11, d, 0, 0, 0, 0, loc) }
	records := []*buildStats{
		finishedAt(1, "a", day(1), 2*time.Minute),
		finishedAt(2, "a", day(2), 4*time.Minute),
		finishedAt(3, "b", day(3), 10*time.Minute),
		finishedAt(4, "a", day(10), 6*time.Minute),
	}
	data := computeAnalytics(records, analyticsQuery{days: 7}, now, time.Date(2026, 10, 1, 0, 0, 0, 0, loc), false, nil)
	if data.PreviousDuration.Count != 3 || data.PreviousDuration.P50 != 4*time.Minute || data.PreviousWait.P50 != 10*time.Second {
		t.Errorf("previous duration %+v, wait %+v; want builds 1 to 3", data.PreviousDuration, data.PreviousWait)
	}
	if len(data.Jobs) != 1 {
		t.Fatalf("jobs = %+v, want a only: b had no builds in the range", data.Jobs)
	}
	if a := data.Jobs[0]; a.PreviousDuration.Count != 2 || a.PreviousDuration.P50 != 3*time.Minute || a.PreviousWait.Count != 2 {
		t.Errorf("job a's previous duration %+v, wait %+v; want builds 1 and 2", a.PreviousDuration, a.PreviousWait)
	}
	late := computeAnalytics(records, analyticsQuery{days: 7}, now, day(3), false, nil)
	if late.PreviousDuration != (Percentiles{}) || late.PreviousWait != (Percentiles{}) || late.Jobs[0].PreviousDuration != (Percentiles{}) {
		t.Errorf("with stats since Nov 3: %+v %+v %+v, want none", late.PreviousDuration, late.PreviousWait, late.Jobs[0].PreviousDuration)
	}
}

// Failures group by job and task, the most first, then the newest; at most
// ten
func TestAnalyticsFailures(t *testing.T) {
	now := time.Date(2026, 11, 12, 15, 0, 0, 0, time.UTC)
	id := 0
	build := func(job, task string, status ItemStatus) *buildStats {
		id++
		return &buildStats{ID: id, Job: job, Status: status, FailedTask: task, StartedAt: now.Add(time.Duration(id-100) * time.Minute), Ended: true}
	}
	var records []*buildStats
	for range 3 {
		records = append(records, build("a", "Test", StatusFailed))
	}
	records = append(records,
		build("a", "Deploy", StatusTimedOut),
		build("b", "", StatusFailed),
		build("a", "Test", StatusAborted),
	)
	for range 3 {
		records = append(records, build("b", "Lint", StatusFailed))
	}
	for i := range 10 {
		records = append(records, build("c", "t"+strconv.Itoa(i), StatusFailed))
	}
	got := computeAnalytics(records, analyticsQuery{days: 1}, now, time.Time{}, false, nil).Failures
	if len(got) != 10 {
		t.Fatalf("%d failures, want 10", len(got))
	}
	if got[0].Job != "b" || got[0].Task != "Lint" || got[0].Failures != 3 || got[0].Last.ID != 9 {
		t.Errorf("first = %+v, want b's Lint: as many as a's Test, newer", got[0])
	}
	if got[1].Job != "a" || got[1].Task != "Test" || got[1].Failures != 3 || got[1].Last.ID != 3 {
		t.Errorf("second = %+v, want a's Test, the aborted build left out", got[1])
	}
	if got[2].Task != "t9" || got[9].Task != "t2" {
		t.Errorf("then %s to %s, want the newest single failures t9 to t2", got[2].Task, got[9].Task)
	}

	a := computeAnalytics(records, analyticsQuery{days: 1, job: "a"}, now, time.Time{}, false, nil).Failures
	want := []TaskFailures{{Job: "a", Task: "Test", Failures: 3, Last: outcomeOf(records[2])}, {Job: "a", Task: "Deploy", Failures: 1, Last: outcomeOf(records[3])}}
	if !equalJSON(a, want) {
		t.Errorf("job a's failures = %+v, want %+v", a, want)
	}
	b := computeAnalytics(records, analyticsQuery{days: 1, job: "b"}, now, time.Time{}, false, nil).Failures
	if len(b) != 2 || b[1].Task != "" || b[1].Failures != 1 {
		t.Errorf("job b's failures = %+v, want Lint, then the failure outside a task", b)
	}
	if none := computeAnalytics(nil, analyticsQuery{days: 1}, now, time.Time{}, false, nil); none.Failures == nil {
		t.Error("failures = null without builds, want []")
	}
}

// Each job says whether it exists and its limit; existing leaves out the
// builds of jobs that don't
func TestAnalyticsExistingJobs(t *testing.T) {
	now := time.Date(2026, 11, 12, 15, 0, 0, 0, time.UTC)
	records := []*buildStats{
		finishedAt(1, "a", now, time.Minute),
		finishedAt(2, "gone", now, time.Minute),
	}
	known := map[string]jobInfo{"a": {concurrency: 2, concurrencyKey: "pr/1"}, "idle": {}}
	all := computeAnalytics(records, analyticsQuery{days: 7}, now, time.Time{}, false, known)
	if all.Totals.Builds != 2 || len(all.Jobs) != 2 {
		t.Fatalf("all jobs: %d builds, jobs %+v", all.Totals.Builds, all.Jobs)
	}
	for _, job := range all.Jobs {
		switch job.Name {
		case "a":
			if !job.Exists || job.Concurrency != 2 || job.ConcurrencyKey != "pr/1" {
				t.Errorf("job a = %+v, want it to exist with its limit", job)
			}
		case "gone":
			if job.Exists || job.Concurrency != 0 {
				t.Errorf("job gone = %+v, want it not to exist", job)
			}
		}
	}
	existing := computeAnalytics(records, analyticsQuery{days: 7, existing: true}, now, time.Time{}, false, known)
	if existing.Totals.Builds != 1 || len(existing.Jobs) != 1 || existing.Jobs[0].Name != "a" {
		t.Errorf("existing: %d builds, jobs %+v; want a's only", existing.Totals.Builds, existing.Jobs)
	}
}

func TestAnalyticsQueryExisting(t *testing.T) {
	for query, want := range map[string]bool{"existing=true": true, "existing=1": true, "existing=yes": false, "existing=false": false, "": false} {
		values, _ := url.ParseQuery(query)
		if q, err := analyticsQueryFrom(values); err != nil || q.existing != want {
			t.Errorf("%q: existing %t, %v; want %t", query, q.existing, err, want)
		}
	}
}
