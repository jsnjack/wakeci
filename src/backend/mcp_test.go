package main

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// bearer adds an API key to every request
type bearer struct {
	token string
}

func (b bearer) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+b.token)
	return http.DefaultTransport.RoundTrip(r)
}

// mcpSession connects an MCP client with token to the key router
func mcpSession(t *testing.T, router http.Handler, token string) *mcp.ClientSession {
	t.Helper()
	server := httptest.NewServer(router)
	t.Cleanup(server.Close)
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	session, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{
		Endpoint:   server.URL + "/mcp",
		HTTPClient: &http.Client{Transport: bearer{token: token}},
	}, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(func() {
		if err := session.Close(); err != nil {
			t.Logf("close session: %v", err)
		}
	})
	return session
}

// callTool returns the tool's text, or its error text with isError
func callTool(t *testing.T, session *mcp.ClientSession, name string, args map[string]any) (string, bool) {
	t.Helper()
	result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		t.Fatalf("call %s: %v", name, err)
	}
	var text strings.Builder
	for _, content := range result.Content {
		if c, ok := content.(*mcp.TextContent); ok {
			text.WriteString(c.Text)
		}
	}
	return text.String(), result.IsError
}

func TestMCPTools(t *testing.T) {
	router := newAPIKeyTestEnv(t)
	useQueue(t, &Queue{})
	addFailedTestBuild(t)
	token := createTestKey(t, url.Values{"name": {"agent"}, "scope": {"read"}, "job": {"deploy"}})
	session := mcpSession(t, router, token)

	tools, err := session.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatalf("list tools: %v", err)
	}
	var names []string
	for _, tool := range tools.Tools {
		names = append(names, tool.Name)
	}
	slices.Sort(names)
	// A read key doesn't list run_job and abort_build, and is told why
	want := []string{"analytics", "build_summary", "find_builds", "job_insights", "list_jobs", "read_artifact", "read_log", "whoami"}
	if !slices.Equal(names, want) {
		t.Errorf("tools = %q, want %q", names, want)
	}
	if instructions := session.InitializeResult().Instructions; !strings.Contains(instructions, "doesn't have the run scope") {
		t.Errorf("instructions = %q, want them to name the missing run scope", instructions)
	}
	for _, tool := range []string{"run_job", "abort_build"} {
		if _, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: tool, Arguments: map[string]any{"name": "deploy", "id": 7}}); err == nil {
			t.Errorf("a read key could call %s", tool)
		}
	}

	tests := []struct {
		tool        string
		args        map[string]any
		wantError   bool
		wantContain string
	}{
		{"whoami", nil, false, `"auth":"apikey"`},
		{"list_jobs", nil, false, `"name":"deploy"`},
		{"list_jobs", map[string]any{"search": "night"}, false, `"jobs":[]`},
		{"find_builds", map[string]any{"job": "deploy"}, false, `"id":7`},
		{"find_builds", map[string]any{"status": "done"}, true, "invalid status"},
		{"build_summary", map[string]any{"id": 7, "tail": 1}, false, "FAILED test_login"},
		{"build_summary", map[string]any{"id": 2}, true, "403 Forbidden: This API key doesn't cover that job"},
		{"build_summary", map[string]any{"id": 99}, true, "build 99 not found on this server"},
		{"read_log", map[string]any{"build": 7, "task": 1, "grep": "failed"}, false, "300: FAILED test_login"},
		{"read_log", map[string]any{"build": 7, "task": 0}, false, "line 3"},
		{"read_log", map[string]any{"build": 7, "task": 2}, true, "wrote no log"},
		{"analytics", map[string]any{"days": 7}, false, `"days":7`},
		{"analytics", map[string]any{"trigger": "robot"}, true, "trigger must be one of"},
		{"job_insights", map[string]any{"job": "deploy"}, false, `"stoppedAt":[{"builds":1,"task":"Test"}]`},
		{"job_insights", map[string]any{"job": "nightly"}, true, "doesn't cover that job"},
	}
	for _, tt := range tests {
		args, err := json.Marshal(tt.args)
		if err != nil {
			t.Fatalf("encode %+v: %v", tt.args, err)
		}
		t.Run(tt.tool+" "+string(args), func(t *testing.T) {
			text, isError := callTool(t, session, tt.tool, tt.args)
			if isError != tt.wantError {
				t.Errorf("isError = %t, want %t; text %q", isError, tt.wantError, text)
			}
			if !strings.Contains(text, tt.wantContain) {
				t.Errorf("text = %q, want it to contain %q", text, tt.wantContain)
			}
		})
	}
}

func TestMCPRunJobAndArtifacts(t *testing.T) {
	router := newAPIKeyTestEnv(t)
	addFailedTestBuild(t)
	token := createTestKey(t, url.Values{"name": {"agent"}, "scope": {"read", "run"}, "job": {"deploy"}})
	session := mcpSession(t, router, token)

	// A disabled job stops RunJob before it queues a build, with an error
	// that only the run handler gives
	if rec := adminRequest("POST", "/api/job/deploy/set_active", url.Values{"active": {"false"}}); rec.Code != http.StatusOK {
		t.Fatalf("disable job: %d %q", rec.Code, rec.Body.String())
	}
	if text, isError := callTool(t, session, "run_job", map[string]any{"name": "deploy", "params": map[string]any{"TARGET": "{{ secrets.TOKEN }}"}}); !isError || !strings.Contains(text, "references a secret") {
		t.Errorf("run with a secret: %q, error %t", text, isError)
	}
	if text, isError := callTool(t, session, "run_job", map[string]any{"name": "deploy"}); !isError || !strings.Contains(text, "not enabled") {
		t.Errorf("run a disabled job: %q, error %t; want the run handler's answer", text, isError)
	}

	writeArtifact(t, 7, "report.json", "{\"failed\": 1}")
	writeArtifact(t, 7, "screenshot.png", "\x89PNG\x00\x01")
	if text, isError := callTool(t, session, "read_artifact", map[string]any{"build": 7, "path": "report.json"}); isError || text != `{"failed": 1}` {
		t.Errorf("text artifact: %q, error %t", text, isError)
	}
	if text, isError := callTool(t, session, "read_artifact", map[string]any{"build": 7, "path": "screenshot.png"}); !isError || !strings.Contains(text, "isn't text") {
		t.Errorf("binary artifact: %q, error %t", text, isError)
	}
}

func TestMCPNeedsAnAPIKey(t *testing.T) {
	router := newAPIKeyTestEnv(t)
	server := httptest.NewServer(router)
	t.Cleanup(server.Close)
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	_, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{
		Endpoint:   server.URL + "/mcp",
		HTTPClient: &http.Client{Transport: bearer{token: "wk_000000000000_wrong"}},
	}, nil)
	if err == nil || !strings.Contains(err.Error(), "Unauthorized") {
		t.Errorf("connect with a wrong key: %v, want 401", err)
	}
}

func writeArtifact(t *testing.T, build int, name, content string) {
	t.Helper()
	dir := filepath.Join(Config.WorkDir, "wakespace", strconv.Itoa(build), "artifacts")
	if err := os.MkdirAll(dir, 0755); err != nil {
		t.Fatalf("create artifacts: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0644); err != nil {
		t.Fatalf("write artifact: %v", err)
	}
}

// A key lists the tools its scopes allow, whoami always; the help page lists
// them all
func TestMCPListsTheKeysTools(t *testing.T) {
	router := newAPIKeyTestEnv(t)
	tests := []struct {
		scopes []string
		want   []string
		note   string
	}{
		{[]string{ScopeRun}, []string{"abort_build", "run_job", "whoami"}, "doesn't have the read scope"},
		{[]string{ScopeRead, ScopeRun}, []string{"abort_build", "analytics", "build_summary", "find_builds", "job_insights", "list_jobs", "read_artifact", "read_log", "run_job", "whoami"}, ""},
	}
	for _, tt := range tests {
		token := createTestKey(t, url.Values{"name": {strings.Join(tt.scopes, "-")}, "scope": tt.scopes, "job": {"deploy"}})
		session := mcpSession(t, router, token)
		tools, err := session.ListTools(context.Background(), nil)
		if err != nil {
			t.Fatalf("list tools: %v", err)
		}
		var names []string
		for _, tool := range tools.Tools {
			names = append(names, tool.Name)
		}
		slices.Sort(names)
		if !slices.Equal(names, tt.want) {
			t.Errorf("%v: tools = %q, want %q", tt.scopes, names, tt.want)
		}
		instructions := session.InitializeResult().Instructions
		if (tt.note == "") != !strings.Contains(instructions, "scope, so the tools") || (tt.note != "" && !strings.Contains(instructions, tt.note)) {
			t.Errorf("%v: instructions = %q, want note %q", tt.scopes, instructions, tt.note)
		}
	}
}

// /mcp tells a client without a key to send one, without counting it as a
// failed attempt, and a client asking for a stream that there is none
func TestMCPAnswersWithoutAKeyOrAStream(t *testing.T) {
	keyRouter := newAPIKeyTestEnv(t)
	handler := routeAPIKeys(keyRouter, http.NotFoundHandler())
	token := createTestKey(t, url.Values{"name": {"agent"}, "scope": {"read"}, "job": {"deploy"}})
	tests := []struct {
		name, method, auth string
		want               int
		header, wantHeader string
	}{
		{"no key", "POST", "", http.StatusUnauthorized, "WWW-Authenticate", `Bearer realm="wakeci"`},
		{"the password", "POST", "Basic OmFkbWlu", http.StatusUnauthorized, "WWW-Authenticate", `Bearer realm="wakeci"`},
		{"a stream with a key", "GET", "Bearer " + token, http.StatusMethodNotAllowed, "Allow", "POST"},
		{"a stream with a wrong key", "GET", "Bearer wk_nosuch_secret", http.StatusUnauthorized, "WWW-Authenticate", `Bearer error="invalid_token"`},
		{"a stream without a key", "GET", "", http.StatusUnauthorized, "WWW-Authenticate", `Bearer realm="wakeci"`},
	}
	for _, tt := range tests {
		req := httptest.NewRequest(tt.method, "/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"tools/list"}`))
		req.Header.Set("Content-Type", "application/json")
		if tt.auth != "" {
			req.Header.Set("Authorization", tt.auth)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != tt.want || rec.Header().Get(tt.header) != tt.wantHeader {
			t.Errorf("%s: %d %s %q, want %d %q", tt.name, rec.Code, tt.header, rec.Header().Get(tt.header), tt.want, tt.wantHeader)
		}
		if tt.want == http.StatusUnauthorized && tt.auth == "" && !strings.Contains(rec.Body.String(), "API key") {
			t.Errorf("%s: body %q doesn't say to send an API key", tt.name, rec.Body.String())
		}
	}
	// A client that sends no key isn't blocked like one that guesses keys
	for range authMaxFailures + 2 {
		req := httptest.NewRequest("POST", "/mcp", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("request without a key: %d, want 401 every time", rec.Code)
		}
	}
}

// A change made through MCP is audited like the same request to the API,
// and its request line names the MCP client
func TestMCPCallsAreAuditedAndLogged(t *testing.T) {
	router := newAPIKeyTestEnv(t)
	token := createTestKey(t, url.Values{"name": {"agent"}, "scope": {"run"}, "job": {"deploy"}})
	keyID := strings.Split(token, "_")[1]
	session := mcpSession(t, router, token)
	buf := &syncBuffer{}
	oldLog := requestLog
	requestLog = slog.New(slog.NewJSONHandler(buf, nil))
	t.Cleanup(func() { requestLog = oldLog })
	if rec := adminRequest("POST", "/api/job/deploy/set_active", url.Values{"active": {"false"}}); rec.Code != http.StatusOK {
		t.Fatalf("disable job: %d", rec.Code)
	}

	events, _ := captureAudit(t)
	callTool(t, session, "run_job", map[string]any{"name": "deploy"})
	var run auditEvent
	for _, event := range events() {
		if event["event"] == "build.run" {
			run = event
		}
	}
	checkAuditEvent(t, run, map[string]string{"event": "build.run", "outcome": "failed", "status": "400", "auth": "apikey", "apiKey": keyID, "job": "deploy"})
	if !strings.Contains(buf.String(), `"path":"/api/job/deploy/run"`) || !strings.Contains(buf.String(), `"ua":"wakeci-mcp`) {
		t.Errorf("request lines = %s, want the run with the MCP client", buf.String())
	}
}
