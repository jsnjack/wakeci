package main

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
)

// Sizes of log excerpts
const (
	defaultSummaryTail = 100
	maxTailLines       = 10000
	// maxExcerptBytes caps an excerpt, since one line can be huge
	maxExcerptBytes = 256 * 1024
	maxGrepMatches  = 1000
	maxGrepLength   = 200
	// maxSummaryTails is how many failed tasks get the end of their log
	maxSummaryTails = 10
)

// failedTaskStatuses are the statuses of tasks whose logs a summary shows
var failedTaskStatuses = []ItemStatus{StatusFailed, StatusTimedOut, StatusAborted}

// BuildSummary is a build in one response, for agents and scripts: its
// status, its tasks and artifacts, and the end of the logs of the tasks that
// went wrong
type BuildSummary struct {
	ID  int    `json:"id"`
	Job string `json:"job"`
	// Status is that of BuildUpdateData: it turns final before the build's
	// on_* and finally tasks run
	Status ItemStatus `json:"status"`
	// Page is the build's page in the web interface
	Page string `json:"page"`
	// StartedAt is that of BuildUpdateData
	StartedAt time.Time `json:"startedAt"`
	// Duration is in nanoseconds, 0 until the build has ended
	Duration     time.Duration       `json:"duration" swaggertype:"integer"`
	DurationText string              `json:"durationText"`
	Params       []map[string]string `json:"params"`
	// JobSummary is what the job wrote to $WAKE_SUMMARY, empty if nothing
	JobSummary string        `json:"jobSummary"`
	Tasks      []*TaskStatus `json:"tasks"`
	// Failed are the tasks that failed, timed out or were aborted, with the
	// end of their logs
	Failed    []FailedTask    `json:"failed"`
	Artifacts []*ArtifactInfo `json:"artifacts"`
}

// FailedTask is a task that went wrong, with the end of its log
type FailedTask struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
	// Kind is that of TaskStatus
	Kind string `json:"kind"`
	// Status is failed, timed out or aborted
	Status ItemStatus `json:"status"`
	Log    string     `json:"log"`
	// Tail is the end of the log, at most the lines asked for
	Tail string `json:"tail"`
}

// HandleBuildSummary returns a build with the end of the logs of its failed
// tasks
// @Summary      Summarize a build: status, tasks, artifacts and the end of the logs of failed tasks
// @Description  One request for "why did this build fail". jobSummary is what the job wrote to $WAKE_SUMMARY; failed lists the tasks that failed, timed out or were aborted, with the last lines of their logs. API key scope: read
// @Tags         build
// @Produce      json
// @Param        id       path    integer   true   "Build ID"
// @Param        tail     query   integer   false  "Lines from the end of each failed task's log, 0 to 10000; 100 if not set"
// @Param        wait     query   integer   false  "Wait up to that many seconds, at most 300, for the build to end, its on_* and finally tasks included; it answers as soon as it has"
// @Success      200      {object}   BuildSummary
// @Failure      400      {string}   string
// @Failure      401      {string}   string
// @Failure      403      {string}   string
// @Failure      404      {string}   string
// @Failure      429      {string}   string
// @Failure      500      {string}   string
// @Router       /api/build/{id}/summary [get]
func HandleBuildSummary(w http.ResponseWriter, r *http.Request) {
	logger := requestLogger(r)
	id, err := buildIDParam(r)
	if err != nil {
		writePlainText(w, logger, http.StatusBadRequest, err.Error())
		return
	}
	tail, err := positiveParam(r.URL.Query(), "tail", 0, maxTailLines, defaultSummaryTail)
	if err != nil {
		writePlainText(w, logger, http.StatusBadRequest, err.Error())
		return
	}
	wait, err := positiveParam(r.URL.Query(), "wait", 0, maxBuildWait, 0)
	if err != nil {
		writePlainText(w, logger, http.StatusBadRequest, err.Error())
		return
	}
	build, err := waitForBuild(r, id, wait)
	if errors.Is(err, errBuildNotFound) {
		writePlainText(w, logger, http.StatusNotFound, err.Error())
		return
	}
	if err != nil {
		logger.Error("get build status", "build", id, "err", err)
		writePlainText(w, logger, http.StatusInternalServerError, err.Error())
		return
	}
	job, err := getBuildConfig(id)
	if err != nil {
		logger.Error("get build config", "build", id, "err", err)
		writePlainText(w, logger, http.StatusInternalServerError, err.Error())
		return
	}
	addTaskLogs(build, job)
	addArtifactURLs(build)
	jobSummary, err := readJobSummary(id)
	if err != nil {
		logger.Error("read job summary", "build", id, "err", err)
	}

	summary := BuildSummary{
		JobSummary:   jobSummary,
		ID:           build.ID,
		Job:          build.Name,
		Status:       build.Status,
		Page:         "/build/" + strconv.Itoa(build.ID),
		StartedAt:    build.StartedAt,
		Duration:     build.Duration,
		DurationText: build.Duration.Round(time.Second).String(),
		Params:       build.Params,
		Tasks:        build.Tasks,
		Failed:       []FailedTask{},
		Artifacts:    build.BuildArtifacts,
	}
	if summary.Tasks == nil {
		summary.Tasks = []*TaskStatus{}
	}
	if summary.Artifacts == nil {
		summary.Artifacts = []*ArtifactInfo{}
	}
	if summary.Params == nil {
		summary.Params = []map[string]string{}
	}
	for _, task := range build.Tasks {
		if !slices.Contains(failedTaskStatuses, task.Status) || len(summary.Failed) >= maxSummaryTails {
			continue
		}
		failed := FailedTask{ID: task.ID, Name: task.Name, Kind: task.Kind, Status: task.Status, Log: task.Log}
		if task.Log != "" && tail > 0 {
			failed.Tail, _, err = tailLines(taskLogFile(id, task.ID), tail, false)
			if err != nil {
				logger.Error("read task log", "build", id, "task", task.ID, "err", err)
			}
		}
		summary.Failed = append(summary.Failed, failed)
	}
	writeCachedJSON(w, r, logger, summary)
}

// HandleTaskLog returns a task's log, its end, or the lines that contain a
// text
// @Summary      Read a task's log, its last lines, or the lines that contain a text
// @Description  Without tail or grep, the whole log (Range works). A running task's log holds every line sent so far. grep returns the lines whose text contains it, ignoring case and the time each line starts with, each after its line number and a colon, at most 1000. With both, the last tail matching lines. API key scope: read
// @Tags         build
// @Produce      plain
// @Param        id       path    integer   true   "Build ID"
// @Param        task     path    integer   true   "Task ID, from status_update.tasks"
// @Param        tail     query   integer   false  "Only the last lines, 1 to 10000"
// @Param        grep     query   string    false  "Only lines whose text contains this, ignoring case and the time each line starts with"
// @Param        case     query   boolean   false  "With grep: match case, which grep otherwise ignores"
// @Param        ansi     query   boolean   false  "The whole log, or with tail its end, with the colour codes and hyperlinks of the task's output (ESC sequences), line for line, if it printed any; else the plain log. Not with grep"
// @Success      200      {string}   string
// @Header       200      {integer}  X-First-Line  "With tail: the number of the first line sent, counting from 1"
// @Failure      400      {string}   string
// @Failure      401      {string}   string
// @Failure      403      {string}   string
// @Failure      404      {string}   string
// @Failure      429      {string}   string
// @Failure      500      {string}   string
// @Router       /api/build/{id}/log/{task} [get]
func HandleTaskLog(w http.ResponseWriter, r *http.Request) {
	logger := requestLogger(r)
	id, err := buildIDParam(r)
	if err != nil {
		writePlainText(w, logger, http.StatusBadRequest, err.Error())
		return
	}
	taskParam := chi.URLParam(r, "task")
	task, err := strconv.Atoi(taskParam)
	if err != nil || task < 0 {
		writePlainText(w, logger, http.StatusBadRequest, fmt.Sprintf("invalid task ID %q", taskParam))
		return
	}
	query := r.URL.Query()
	tail, err := positiveParam(query, "tail", 1, maxTailLines, 0)
	if err != nil {
		writePlainText(w, logger, http.StatusBadRequest, err.Error())
		return
	}
	grep := query.Get("grep")
	if len(grep) > maxGrepLength {
		writePlainText(w, logger, http.StatusBadRequest, fmt.Sprintf("grep is longer than %d bytes", maxGrepLength))
		return
	}

	if _, err := readBuildStatus(id); err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, errBuildNotFound) {
			status = http.StatusNotFound
		}
		writePlainText(w, logger, status, err.Error())
		return
	}
	// A running task keeps its last lines in a buffer. An error means the
	// build has ended, and its tasks wrote their logs out. Tests may run
	// without a queue.
	if GlobalQueue != nil {
		if err := GlobalQueue.FlushLogs(id); err != nil {
			logger.Log(r.Context(), LevelTrace, "flush task logs", "build", id, "err", err)
		}
	}
	path := taskLogFile(id, task)
	if _, err := os.Stat(path); err != nil {
		writePlainText(w, logger, http.StatusNotFound, fmt.Sprintf("task %d of build %d wrote no log", task, id))
		return
	}
	wantsANSI := query.Get("ansi") == "1" || query.Get("ansi") == "true"
	var text string
	switch {
	case grep != "":
		text, err = grepLines(path, grep, tail, query.Get("case") == "1" || query.Get("case") == "true")
	case tail > 0:
		var first int
		err = os.ErrNotExist
		if wantsANSI {
			// The same lines as the plain log, so the same numbers
			text, first, err = tailLines(wakespaceDir(id)+taskANSILogName(task), tail, true)
		}
		if errors.Is(err, os.ErrNotExist) {
			text, first, err = tailLines(path, tail, true)
		}
		if err == nil && first > 0 {
			// The viewer numbers the lines from it, as the live log does
			w.Header().Set("X-First-Line", strconv.Itoa(first))
		}
	default:
		// Opened once and served open: a colour log that a failed write
		// removes meanwhile (dropANSILocked) can't turn the answer into 404
		var file *os.File
		if wantsANSI {
			if f, err := os.Open(wakespaceDir(id) + taskANSILogName(task)); err == nil {
				file = f
			}
		}
		if file == nil {
			if file, err = os.Open(path); err != nil {
				logger.Error("open task log", "build", id, "task", task, "err", err)
				writePlainText(w, logger, http.StatusInternalServerError, err.Error())
				return
			}
		}
		defer closeLog(file, file.Name())
		info, err := file.Stat()
		if err != nil {
			logger.Error("stat task log", "build", id, "task", task, "err", err)
			writePlainText(w, logger, http.StatusInternalServerError, err.Error())
			return
		}
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		http.ServeContent(w, r, "", info.ModTime(), file)
		return
	}
	if err != nil {
		logger.Error("read task log", "build", id, "task", task, "err", err)
		writePlainText(w, logger, http.StatusInternalServerError, err.Error())
		return
	}
	writePlainText(w, logger, http.StatusOK, text)
}

func taskLogFile(build, task int) string {
	return wakespaceDir(build) + taskLogName(task)
}

// tailLines returns the last n lines of the file at path, reading it from
// the end, at most maxExcerptBytes of them, and, if numbered, the number of
// the text's first line in the file (0 for no text). A cut excerpt starts
// with "...", which stands for the line it cut. Numbered, for the log
// viewer, an unfinished last line, of a task that is writing it, is left
// out: the live log sends it whole. The build summary keeps it, as it may
// be the end of what a failed task printed. Numbering reads the file up to
// the tail, so only the log viewer asks.
func tailLines(path string, n int, numbered bool) (string, int, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", 0, fmt.Errorf("open log: %w", err)
	}
	defer closeLog(f, path)
	info, err := f.Stat()
	if err != nil {
		return "", 0, fmt.Errorf("stat log: %w", err)
	}
	const chunk = 64 * 1024
	var data []byte
	offset := info.Size()
	// One newline more than lines, since the file usually ends with one
	for offset > 0 && bytes.Count(data, []byte("\n")) <= n && len(data) < maxExcerptBytes {
		read := min(int64(chunk), offset)
		offset -= read
		part := make([]byte, read)
		if _, err := f.ReadAt(part, offset); err != nil && !errors.Is(err, io.EOF) {
			return "", 0, fmt.Errorf("read log: %w", err)
		}
		data = append(part, data...)
	}
	last := 0
	if numbered {
		data = data[:bytes.LastIndexByte(data, '\n')+1]
		// The file's lines up to what was read, which a running task extends
		before, err := countLinesUpTo(f, path, offset)
		if err != nil {
			return "", 0, fmt.Errorf("count log lines: %w", err)
		}
		last = before + bytes.Count(data, []byte("\n"))
	}
	lines := strings.Split(strings.TrimRight(string(data), "\n"), "\n")
	if offset > 0 && len(lines) > 0 {
		// The first line read is only part of a line
		lines = lines[1:]
	}
	if len(lines) > n {
		lines = lines[len(lines)-n:]
	}
	text := cutExcerpt(strings.Join(lines, "\n"))
	if text == "" || !numbered {
		return text, 0, nil
	}
	return text, last - strings.Count(text, "\n"), nil
}

// lineCounts remembers how many line breaks a log has up to an offset, so
// the log viewer's numbered tail of a long log, asked for on every open and
// after every gap in the live log, counts only what was added since. Logs
// only grow, and a build's ID isn't used again, so a count stays right
var lineCounts = struct {
	sync.Mutex
	byPath map[string]lineCount
}{byPath: map[string]lineCount{}}

type lineCount struct {
	offset int64
	lines  int
}

// maxLineCounts bounds lineCounts; past it, the counts start again
const maxLineCounts = 256

// countLinesUpTo counts the line breaks of f, the log at path, before
// offset, from the count it remembers when it has one
func countLinesUpTo(f *os.File, path string, offset int64) (int, error) {
	lineCounts.Lock()
	known, ok := lineCounts.byPath[path]
	lineCounts.Unlock()
	from, lines := int64(0), 0
	if ok && known.offset <= offset {
		from, lines = known.offset, known.lines
	}
	added, err := countLines(io.NewSectionReader(f, from, offset-from))
	if err != nil {
		return 0, err
	}
	lines += added
	lineCounts.Lock()
	if len(lineCounts.byPath) >= maxLineCounts {
		clear(lineCounts.byPath)
	}
	lineCounts.byPath[path] = lineCount{offset, lines}
	lineCounts.Unlock()
	return lines, nil
}

// countFileLines counts the line breaks of the file at path
func countFileLines(path string) (int, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer closeLog(f, path)
	return countLines(f)
}

// countLines counts the line breaks r holds
func countLines(r io.Reader) (int, error) {
	buf := make([]byte, 256*1024)
	count := 0
	for {
		n, err := r.Read(buf)
		count += bytes.Count(buf[:n], []byte("\n"))
		if errors.Is(err, io.EOF) {
			return count, nil
		}
		if err != nil {
			return count, err
		}
	}
}

// grepLines returns the lines of the file at path whose text contains
// text, ignoring case unless matchCase, after their line numbers: the first
// maxGrepMatches, or the last tail if tail is set
func grepLines(path, text string, tail int, matchCase bool) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", fmt.Errorf("open log: %w", err)
	}
	defer closeLog(f, path)
	wanted := text
	if !matchCase {
		wanted = strings.ToLower(text)
	}
	limit := maxGrepMatches
	if tail > 0 {
		limit = tail
	}
	var matches []string
	more := 0
	reader := bufio.NewReader(f)
	for number := 1; ; number++ {
		line, err := reader.ReadString('\n')
		haystack := logText(line)
		if !matchCase {
			haystack = strings.ToLower(haystack)
		}
		if line != "" && strings.Contains(haystack, wanted) {
			match := strconv.Itoa(number) + ": " + strings.TrimRight(line, "\n")
			switch {
			case tail > 0:
				// Keep the last ones
				matches = append(matches, match)
				if len(matches) > limit {
					matches = matches[1:]
					more++
				}
			case len(matches) < limit:
				matches = append(matches, match)
			default:
				more++
			}
		}
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return "", fmt.Errorf("read log: %w", err)
		}
	}
	result := strings.Join(matches, "\n")
	if more > 0 && tail == 0 {
		result += fmt.Sprintf("\n... %d more matching lines", more)
	}
	return cutExcerpt(result), nil
}

// logText is a task log line without the time it starts with
// ("[    1.200s] "), so a search for 200 doesn't find every line written at
// 1.200 s. ProcessLogEntry starts every line with it.
func logText(line string) string {
	if strings.HasPrefix(line, "[") {
		if end := strings.Index(line, "] "); end != -1 {
			return line[end+2:]
		}
	}
	return line
}

// cutExcerpt keeps the end of text within maxExcerptBytes
func cutExcerpt(text string) string {
	if len(text) <= maxExcerptBytes {
		return text
	}
	return "...\n" + strings.ToValidUTF8(text[len(text)-maxExcerptBytes:], "")
}

func closeLog(f *os.File, path string) {
	if err := f.Close(); err != nil {
		L.Log(context.Background(), LevelTrace, "close log", "path", path, "err", err)
	}
}
