package main

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"gopkg.in/yaml.v2"
)

func TestAgentGuide(t *testing.T) {
	router := newAPIKeyTestEnv(t)
	token := createTestKey(t, url.Values{"name": {"agent"}, "scope": {"read"}, "allJobs": {"true"}})

	main := chi.NewRouter()
	main.Get("/llms.txt", HandleAgentGuide)
	rec := httptest.NewRecorder()
	main.ServeHTTP(rec, httptest.NewRequest("GET", "/llms.txt", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "POST /mcp") || !strings.HasPrefix(rec.Header().Get("Content-Type"), "text/markdown") {
		t.Errorf("without a key: %d %q", rec.Code, rec.Header().Get("Content-Type"))
	}
	if rec := keyRequest(router, "GET", "/llms.txt", token, nil); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "/api/build/<id>/summary") {
		t.Errorf("with a key: %d", rec.Code)
	}

	tests := []struct {
		target, want string
	}{
		{"/build/661292", "this is the web page of build 661292, its API is /api/build/661292 and /api/build/661292/summary"},
		{"/job/test_init", "its API is /api/job/test_init"},
		{"/settings", "see /llms.txt"},
	}
	for _, tt := range tests {
		rec := keyRequest(router, "GET", tt.target, token, nil)
		if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), tt.want) {
			t.Errorf("%s: %d %q, want 403 with %q", tt.target, rec.Code, rec.Body.String(), tt.want)
		}
	}
}

func TestJobSyntax(t *testing.T) {
	router := newAPIKeyTestEnv(t)
	token := createTestKey(t, url.Values{"name": {"agent"}, "scope": {"read"}, "allJobs": {"true"}})

	main := chi.NewRouter()
	main.Route("/docs", docsRoutes)
	rec := httptest.NewRecorder()
	main.ServeHTTP(rec, httptest.NewRequest("GET", "/docs/job.yaml", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "param_info:") || !strings.HasPrefix(rec.Header().Get("Content-Type"), "text/plain") {
		t.Errorf("without a key: %d %q", rec.Code, rec.Header().Get("Content-Type"))
	}
	if rec := keyRequest(router, "GET", "/docs/job.yaml", token, nil); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "tasks:") {
		t.Errorf("with a key: %d", rec.Code)
	}
	if !strings.Contains(string(agentGuide), "/docs/job.yaml") {
		t.Error("the agent guide doesn't point to the job syntax")
	}

	// Every key it shows is one a job file can have (Job, and OnTasks for
	// the hooks, as CreateJobFromFile reads them), and its examples parse
	var file struct {
		Job     `yaml:",inline"`
		OnTasks `yaml:",inline"`
	}
	if err := yaml.UnmarshalStrict(jobSyntax, &file); err != nil {
		t.Fatalf("the job syntax isn't a job: %v", err)
	}
	job := file.Job
	if job.Group == "" || len(job.ParamInfo) == 0 || job.ParamInfo["LOUD"].Type != "bool" || len(job.labelNames()) == 0 {
		t.Errorf("the job syntax doesn't show group, param_info and labels: %+v", job)
	}
}
