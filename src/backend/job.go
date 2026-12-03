package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/robfig/cron/v3"
	yaml "gopkg.in/yaml.v2"

	bolt "go.etcd.io/bbolt"
)

// NewJobTemplate is a template for newly created jobs
// See configDescription.yaml for functionality demonstration
var NewJobTemplate = strings.Trim(`

desc: New job
tasks:
  - name: Print kernel information
    run: uname -a
`, "\n ")

// KindMain is a kind for main tasks - the ones which actually do the job
const KindMain = "main"

// Job represents Job
// Default params are stored as params in yaml files
type Job struct {
	Name          string              `yaml:"name" json:"name"`
	Desc          string              `yaml:"desc" json:"desc"`
	Tasks         []*Task             `yaml:"tasks" json:"tasks"`
	DefaultParams []map[string]string `yaml:"params" json:"defaultParams"`
	Artifacts     []string            `yaml:"artifacts" json:"artifacts"`
	Interval      string              `yaml:"interval" json:"interval"`
	Timeout       string              `yaml:"timeout" json:"timeout"`
	Concurrency   int                 `yaml:"concurrency" json:"concurrency"`
	// ConcurrencyKey, e.g. pr_init/$NAME, makes concurrency count the builds
	// of every job with the same key (cancel.go)
	ConcurrencyKey string `yaml:"concurrency_key" json:"concurrency_key"`
	// CancelGroup, e.g. tests/$BRANCH, makes a build cancel the older builds
	// with the same key, of every job with that group (cancel.go)
	CancelGroup string `yaml:"cancel_group" json:"cancel_group"`
	// CancelUnless is a command: while it succeeds, the build cancels nothing
	CancelUnless string `yaml:"cancel_unless" json:"cancel_unless"`
	Priority     int    `yaml:"priority" json:"priority"`
	// Labels are the params that say what a build is about, shown first in
	// the feed, in this order; without it, the params named *_LABEL
	Labels []string `yaml:"labels" json:"labels"`
	// Color asks the tools of every task to print colours (colorEnv)
	Color bool `yaml:"color" json:"color"`
	// ParamInfo explains params to the run form, apart from params so
	// existing files don't change
	ParamInfo map[string]ParamInfo `yaml:"param_info" json:"param_info"`
	// Group puts the job under a heading on the jobs page; without it, the
	// page can group jobs by the start of their names
	Group string `yaml:"group" json:"group"`
}

// ParamInfo is what the run form says about a param: what it is for, the
// values it suggests, and whether it is true or false (Type bool)
type ParamInfo struct {
	Desc    string   `yaml:"desc" json:"desc"`
	Options []string `yaml:"options" json:"options"`
	Type    string   `yaml:"type" json:"type"`
}

// paramInfo returns the job's ParamInfo of its params only, never nil
func (j *Job) paramInfo() map[string]ParamInfo {
	info := map[string]ParamInfo{}
	for _, param := range j.DefaultParams {
		for name := range param {
			if value, ok := j.ParamInfo[name]; ok {
				info[name] = value
			}
		}
	}
	return info
}

// colorEnv asks tools that see no terminal to print colours anyway: a job
// or task with color: true gets it. Off by default, since a script that
// parses a tool's output would get the codes.
var colorEnv = []string{"FORCE_COLOR=1", "CLICOLOR_FORCE=1", "PY_COLORS=1"}

// labelSuffix marks a param as a label when the job lists no labels
const labelSuffix = "_LABEL"

// labelNames returns the job's labels: those in its labels list that are
// params, or else its params named *_LABEL, in the order of params
func (j *Job) labelNames() []string {
	params := []string{}
	for _, param := range j.DefaultParams {
		for name := range param {
			params = append(params, name)
		}
	}
	labels := []string{}
	if len(j.Labels) > 0 {
		for _, name := range j.Labels {
			if slices.Contains(params, name) && !slices.Contains(labels, name) {
				labels = append(labels, name)
			}
		}
		return labels
	}
	for _, name := range params {
		if strings.HasSuffix(name, labelSuffix) {
			labels = append(labels, name)
		}
	}
	return labels
}

// AddToCron adds a job to cron
func (j *Job) AddToCron() error {
	// Remove cron entry if the job is already in cron
	RemoveJobFromCron(j.Name)

	if j.Interval == "" {
		return nil
	}

	intervalStr := j.Interval
	if !strings.HasPrefix(intervalStr, "CRON_TZ=") && Config.Timezone != "" {
		intervalStr = "CRON_TZ=" + Config.Timezone + " " + intervalStr
	}

	_, err := GlobalCron.AddJob(intervalStr, j)
	L.Info("added job to cron", "job", j.Name, "interval", intervalStr)
	return err
}

// Run is used to run a job via cron
func (j *Job) Run() {
	var params url.Values
	build, err := RunJob(j.Name, params, false, buildTrigger{Kind: TriggerInterval}, buildGroup{}, nil)
	if err != nil {
		L.Error("schedule build via cron", "job", j.Name, "err", err)
		auditScheduled("build.run", "failed", "trigger", "interval", "job", j.Name, "reason", err.Error())
		return
	}
	build.Logger.Info("build scheduled via cron", "job", j.Name)
	auditScheduled("build.run", "ok", "trigger", "interval", "job", j.Name, "build", build.ID)
}

// Used to verify interval before saving after editing
func (j *Job) verifyInterval() error {
	if j.Interval == "" {
		return nil
	}
	_, err := cron.ParseStandard(j.Interval)
	return err
}

// Task is a command to execute
type Task struct {
	// ID is the task's position in the job's tasks, which start with the
	// on_pending and on_running tasks, so the first main task's ID may not
	// be 0
	ID      int               `json:"id"`
	Name    string            `yaml:"name" json:"name"`
	Command string            `yaml:"run" json:"run"`
	When    string            `yaml:"when" json:"when"`
	If      string            `yaml:"if" json:"if"`
	Env     map[string]string `yaml:"env" json:"env"`
	Status  ItemStatus        `json:"status"`
	// Kind is main for the job's tasks, or pending, running, failed,
	// aborted, finished or finally for those of on_pending, on_running,
	// on_failed, on_aborted, on_finished and finally
	Kind         string  `json:"kind"`
	IncludePath  string  `yaml:"include" json:"include"`
	Block        []*Task `yaml:"block" json:"block"`
	IgnoreErrors bool    `yaml:"ignore_errors" json:"ignore_errors"`
	startedAt    time.Time
	duration     time.Duration
	// Color asks the task's tools to print colours (colorEnv)
	Color bool `yaml:"color" json:"color"`
}

// OnTasks is a list of tasks that should be ran on status change
type OnTasks struct {
	OnPending  []*Task `yaml:"on_pending"`
	OnRunning  []*Task `yaml:"on_running"`
	OnFailed   []*Task `yaml:"on_failed"`
	OnAborted  []*Task `yaml:"on_aborted"`
	OnFinished []*Task `yaml:"on_finished"`
	Finally    []*Task `yaml:"finally"`
}

// CreateJobFromFile reads job from a file
func CreateJobFromFile(path string) (*Job, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	job := Job{}
	err = yaml.Unmarshal(data, &job)
	if err != nil {
		return nil, err
	}

	// Assign main kind to all tasks
	for _, t := range job.Tasks {
		t.Kind = KindMain
	}

	ot := OnTasks{}
	err = yaml.Unmarshal(data, &ot)
	if err != nil {
		return nil, err
	}

	if ot.OnRunning != nil {
		for _, t := range ot.OnRunning {
			t.Kind = StatusRunning
		}
		job.Tasks = append(ot.OnRunning, job.Tasks...)
	}

	if ot.OnPending != nil {
		for _, t := range ot.OnPending {
			t.Kind = StatusPending
		}
		job.Tasks = append(ot.OnPending, job.Tasks...)
	}

	if ot.OnFailed != nil {
		for _, t := range ot.OnFailed {
			t.Kind = StatusFailed
		}
		job.Tasks = append(job.Tasks, ot.OnFailed...)
	}

	if ot.OnAborted != nil {
		for _, t := range ot.OnAborted {
			t.Kind = StatusAborted
		}
		job.Tasks = append(job.Tasks, ot.OnAborted...)
	}

	if ot.OnFinished != nil {
		for _, t := range ot.OnFinished {
			t.Kind = StatusFinished
		}
		job.Tasks = append(job.Tasks, ot.OnFinished...)
	}

	if ot.Finally != nil {
		for _, t := range ot.Finally {
			t.Kind = "finally"
		}
		job.Tasks = append(job.Tasks, ot.Finally...)
	}

	// Expand included and blocks
	err = ExpandTasks(&job.Tasks)
	if err != nil {
		return nil, err
	}

	// Assign tasks ids and status
	for i, t := range job.Tasks {
		t.ID = i
		t.Status = StatusPending
	}

	job.Name = GetJobNameFromPath(path)

	L.Debug("read job from file", "path", path, "job", job.Name, "tasks", len(job.Tasks))
	return &job, nil
}

// GetJobNameFromPath returns job name from path to job file. It is a filename
// without extension
func GetJobNameFromPath(path string) string {
	_, nameExt := filepath.Split(path)
	return nameExt[0 : len(nameExt)-len(Config.jobsExt)]
}

// isValidJobName reports whether name is safe to use as a job file name
// directly under Config.JobDir. Handlers that take a job name from a chi
// URL parameter get this guarantee for free from the router (a path
// parameter can never contain a separator); this exists for the one handler
// that takes a job name from form/query data instead.
func isValidJobName(name string) bool {
	return name != "" && !strings.ContainsAny(name, "/\\")
}

// ScanAllJobs scans for all available jobs and saves them in database
func ScanAllJobs() {
	// Clean Cron entries
	L.Debug("cleaning all cron entries")
	for _, entry := range GlobalCron.Entries() {
		GlobalCron.Remove(entry.ID)
	}
	pattern := Config.JobDir + "*" + Config.jobsExt
	files, err := filepath.Glob(pattern)
	if err != nil {
		L.Error("glob job files", "pattern", pattern, "err", err)
		return
	}
	for _, f := range files {
		err := RegisterJob(f)
		if err != nil {
			L.Error("register job", "file", f, "err", err)
		}
	}
}

// RegisterJob registers a job in database and cron
func RegisterJob(filename string) error {
	job, err := CreateJobFromFile(filename)
	if err != nil {
		return err
	}
	err = DB.Update(func(tx *bolt.Tx) error {
		jobsBucket := tx.Bucket(JobsBucket)

		jb, err := jobsBucket.CreateBucketIfNotExists([]byte(job.Name))
		if err != nil {
			return err
		}
		paramsB, err := json.Marshal(job.DefaultParams)
		if err != nil {
			return err
		}
		err = jb.Put([]byte("defaultParams"), paramsB)
		if err != nil {
			return err
		}
		labelsB, err := json.Marshal(job.labelNames())
		if err != nil {
			return err
		}
		err = jb.Put([]byte("labels"), labelsB)
		if err != nil {
			return err
		}
		err = jb.Put([]byte("group"), []byte(job.Group))
		if err != nil {
			return err
		}
		infoB, err := json.Marshal(job.paramInfo())
		if err != nil {
			return err
		}
		err = jb.Put([]byte("paramInfo"), infoB)
		if err != nil {
			return err
		}
		err = jb.Put([]byte("desc"), []byte(job.Desc))
		if err != nil {
			return err
		}
		err = jb.Put([]byte("interval"), []byte(job.Interval))
		if err != nil {
			return err
		}
		err = putJobLimit(jb, job)
		if err != nil {
			return err
		}
		isActive := jb.Get([]byte("active"))
		if isActive == nil {
			err = jb.Put([]byte("active"), []byte("true"))
			if err != nil {
				return err
			}
		}
		return nil
	})

	if err != nil {
		return err
	}
	err = job.AddToCron()
	if err == nil {
		L.Info("registered job", "job", job.Name)
	}
	return err
}

// UnregisterJob removes a job from database and cron
func UnregisterJob(filename string) {
	jobName := GetJobNameFromPath(filename)
	RemoveJobFromCron(jobName)
	CleanupJobsBucket()
	L.Info("unregistered job", "job", jobName)
}

func RemoveJobFromCron(name string) {
	for _, entry := range GlobalCron.Entries() {
		entryJob, ok := entry.Job.(*Job)
		if ok && entryJob.Name == name {
			GlobalCron.Remove(entry.ID)
			L.Debug("removing job from cron", "job", name)
		}
	}
}

// runOrigin is the build whose tasks start a run, and the abort scope they
// run in
type runOrigin struct {
	build int
	scope *abortScope
}

// RunJob creates a new build and schedules it for execution. trigger says
// who or what started it, and group which build, if one did
func RunJob(name string, params url.Values, untrustedParams bool, trigger buildTrigger, group buildGroup, origin *runOrigin) (*Build, error) {
	// Check if job is enabled
	err := DB.View(func(tx *bolt.Tx) error {
		b := tx.Bucket([]byte(JobsBucket))
		jb := b.Bucket([]byte(name))
		if jb == nil {
			return fmt.Errorf("invalid job name: %s", name)
		}
		isActive := jb.Get([]byte("active"))
		if isActive == nil {
			return fmt.Errorf("unknown if job %s is active", name)
		}
		if string(isActive) != "true" {
			return fmt.Errorf("job %s is not enabled", name)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	jobFile := Config.JobDir + name + Config.jobsExt
	job, err := CreateJobFromFile(jobFile)
	if err != nil {
		// Says which file, since the error may only name a line
		return nil, fmt.Errorf("%s%s can't be read: %w", name, Config.jobsExt, err)
	}
	// origin is the build whose tasks start this one, and their abort
	// scope: their token's (HandleRunJob), else the parent's current one. An
	// abort stops them, so a build they start then is refused; one they
	// started just before goes with them (abortLeftover), since an abort of
	// their group may miss it. Its on_aborted and finally tasks run in a new
	// scope, with a new token, and may start builds. A token's scope needs
	// no queue: on_pending tasks run before their build is queued
	if group.Parent != 0 && origin == nil {
		if parent := GlobalQueue.Live(group.Parent); parent != nil {
			origin = &runOrigin{build: parent.ID, scope: parent.currentAbort()}
		}
	}
	if origin != nil && origin.scope.stopped() != "" {
		return nil, fmt.Errorf("build %d was aborted", origin.build)
	}
	build, err := GlobalQueue.addNewBuild(func() (*Build, error) {
		build, err := createBuild(job, jobFile, untrustedParams, params, group)
		if err != nil {
			return nil, err
		}
		build.mutex.Lock()
		build.trigger = trigger
		build.mutex.Unlock()
		// Its starting tasks were aborted since the check above: aborted
		// before it is queued, it cancels no older build (Queue.Add)
		if origin != nil && origin.scope.stopped() != "" {
			build.requestAbort(StatusAborted, "", fmt.Sprintf("as #%d, which started it, was aborted", origin.build))
		}
		return build, nil
	})
	if err != nil {
		return nil, err
	}
	abortLeftover(build, origin)
	build.BroadcastUpdate()
	GlobalQueue.Take()
	return build, nil
}

// abortLeftover aborts build, now queued, if the tasks that started it
// (origin) were aborted meanwhile. A cancel_group abort reads
// the parent's group after it aborts them (applySupersede), and build joined
// the group before it was queued, so either that read finds build in the
// queue or this sees the abort.
func abortLeftover(build *Build, origin *runOrigin) {
	if origin == nil || origin.scope.stopped() == "" {
		return
	}
	// Aborted already (RunJob, as it was created): another abort would stop
	// its on_aborted and finally tasks, which may run by now
	build.mutex.Lock()
	requested := build.abortRequested
	build.mutex.Unlock()
	if requested {
		return
	}
	build.Logger.Info("aborting a build started as its origin was aborted", "origin", origin.build)
	if err := GlobalQueue.AbortBy(build.ID, StatusAborted, fmt.Sprintf("as #%d, which started it, was aborted", origin.build)); err != nil {
		build.Logger.Info("abort a build its parent started as it was aborted", "err", err)
	}
}

// InitJobWatcher initializes watcher which uses fsnotify to watch for changes
// in the folder with job files. It is always run in its own goroutine, so on
// setup failure it logs and returns instead of exiting the whole process.
func InitJobWatcher(jobDir string, jobsExt string) {
	watcher, err := fsnotify.NewWatcher()
	if err != nil {
		L.Error("create job file watcher", "err", err)
		return
	}
	defer func() {
		if err := watcher.Close(); err != nil {
			L.Log(context.Background(), LevelTrace, "close job file watcher", "err", err)
		}
	}()

	err = watcher.Add(jobDir)
	if err != nil {
		L.Error("watch job dir", "dir", jobDir, "err", err)
		return
	}

	for {
		select {
		// Read from Errors.
		case err, ok := <-watcher.Errors:
			if !ok { // Channel was closed (i.e. Watcher.Close() was called).
				return
			}
			L.Error("job file watcher", "err", err)
		// Read from Events.
		case event, ok := <-watcher.Events:
			if !ok { // Channel was closed (i.e. Watcher.Close() was called).
				return
			}
			if strings.HasSuffix(event.Name, jobsExt) {
				if event.Has(fsnotify.Create | fsnotify.Write) {
					L.Info("jobs dir watcher", "op", event.Op.String(), "file", event.Name)
					err := RegisterJob(event.Name)
					if err != nil {
						L.Error("register job", "file", event.Name, "err", err)
					}
				}
				if event.Has(fsnotify.Remove) {
					L.Info("jobs dir watcher", "op", event.Op.String(), "file", event.Name)
					UnregisterJob(event.Name)
				}
			}
		}
	}
}

// putJobLimit saves the job's concurrency and concurrency key in its entry
// in JobsBucket, for the jobs list and the analytics
func putJobLimit(jb *bolt.Bucket, job *Job) error {
	if err := jb.Put([]byte("concurrency"), []byte(strconv.Itoa(job.Concurrency))); err != nil {
		return err
	}
	return jb.Put([]byte("concurrencyKey"), []byte(job.ConcurrencyKey))
}

// jobLimit returns the concurrency and concurrency key putJobLimit saved;
// 0 and empty for an entry from before wakeci saved them, until the job is
// registered again (every start does)
func jobLimit(jb *bolt.Bucket) (int, string) {
	concurrency, _ := strconv.Atoi(string(jb.Get([]byte("concurrency"))))
	return concurrency, string(jb.Get([]byte("concurrencyKey")))
}
