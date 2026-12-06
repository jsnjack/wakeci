package main

import (
	"context"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// captureLogs runs initLogger with stderr sent to a file, calls log, and
// returns what stderr received
func captureLogs(t *testing.T, tracePath string, debug bool, log func()) string {
	t.Helper()
	oldL, oldRequestLog, oldDefault, oldStderr := L, requestLog, slog.Default(), os.Stderr
	t.Cleanup(func() {
		L, requestLog, os.Stderr = oldL, oldRequestLog, oldStderr
		slog.SetDefault(oldDefault)
	})
	stderrPath := filepath.Join(t.TempDir(), "stderr")
	stderr, err := os.Create(stderrPath)
	if err != nil {
		t.Fatalf("create stderr file: %v", err)
	}
	os.Stderr = stderr
	cleanup := initLogger(tracePath, debug)
	log()
	cleanup()
	os.Stderr = oldStderr
	if err := stderr.Close(); err != nil {
		t.Fatalf("close stderr file: %v", err)
	}
	return readFile(t, stderrPath)
}

func TestLoggerFlagsCombine(t *testing.T) {
	tests := []struct {
		name         string
		debug, trace bool
		wantStderr   []string
		notStderr    []string
		wantTrace    []string
	}{
		{
			name:       "no flags",
			wantStderr: []string{"msg=warning", "Listening on :8081"},
			notStderr:  []string{"msg=debug", "msg=trace"},
		},
		{
			name:       "debug",
			debug:      true,
			wantStderr: []string{"msg=warning", "msg=debug", "Listening on :8081"},
			notStderr:  []string{"msg=trace"},
		},
		{
			name:       "trace",
			trace:      true,
			wantStderr: []string{"msg=warning", "Listening on :8081"},
			notStderr:  []string{"msg=debug", "msg=trace"},
			wantTrace:  []string{"msg=warning", "msg=debug", "msg=trace", `msg="Listening on :8081"`},
		},
		{
			// --trace used to win, and stderr stayed at warnings
			name:       "debug and trace",
			debug:      true,
			trace:      true,
			wantStderr: []string{"msg=warning", "msg=debug", "Listening on :8081"},
			notStderr:  []string{"msg=trace"},
			wantTrace:  []string{"msg=warning", "msg=debug", "msg=trace", `msg="Listening on :8081"`},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tracePath := ""
			if tt.trace {
				tracePath = filepath.Join(t.TempDir(), "trace.log")
			}
			stderr := captureLogs(t, tracePath, tt.debug, func() {
				L.Warn("warning")
				L.Debug("debug")
				L.Log(context.Background(), LevelTrace, "trace")
				announce("Listening on :8081")
			})
			for _, want := range tt.wantStderr {
				if !strings.Contains(stderr, want) {
					t.Errorf("stderr lacks %s:\n%s", want, stderr)
				}
			}
			for _, unwanted := range tt.notStderr {
				if strings.Contains(stderr, unwanted) {
					t.Errorf("stderr has %s:\n%s", unwanted, stderr)
				}
			}
			if tracePath == "" {
				return
			}
			trace := readFile(t, tracePath)
			for _, want := range tt.wantTrace {
				if !strings.Contains(trace, want) {
					t.Errorf("trace log lacks %s:\n%s", want, trace)
				}
			}
		})
	}
}

func TestTraceLogNotOpenedThroughSymlink(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "target")
	if err := os.WriteFile(target, []byte("keep"), 0o600); err != nil {
		t.Fatalf("write target: %v", err)
	}
	link := filepath.Join(dir, "trace.log")
	if err := os.Symlink(target, link); err != nil {
		t.Fatalf("symlink: %v", err)
	}
	stderr := captureLogs(t, link, false, func() {
		L.Log(context.Background(), LevelTrace, "trace")
	})
	if got := readFile(t, target); got != "keep" {
		t.Errorf("symlink target = %q, want it untouched", got)
	}
	if !strings.Contains(stderr, "open trace log") {
		t.Errorf("stderr doesn't report the trace log failure:\n%s", stderr)
	}
}
