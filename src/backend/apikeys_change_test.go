package main

import (
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"
)

// storedKey reads the key with id from the database, failing the test if
// it isn't there
func storedKey(t *testing.T, id string) *APIKey {
	t.Helper()
	key, err := readAPIKey(id)
	if err != nil {
		t.Fatalf("read key %s: %v", id, err)
	}
	return key
}

// changeKey changes key id as user with a new session
func changeKey(t *testing.T, id, user string, form url.Values) (int, string) {
	t.Helper()
	rec := manageKeys(t, "POST", "/api/keys/"+id, user, form)
	return rec.Code, strings.TrimSpace(rec.Body.String())
}

// A change applies to the key's next request and keeps its token, expiry
// and creation time
func TestAPIKeyChangeNarrowsAndMoves(t *testing.T) {
	// Builds stay queued
	router := newAuditTestEnv(t)
	token := createTestKey(t, url.Values{"name": {"ci"}, "scope": {"read", "run"}, "job": {"deploy"}})
	id := keyIDOf(token)
	before := storedKey(t, id)
	if rec := keyRequest(router, "POST", "/api/job/deploy/run", token, nil); rec.Code != http.StatusOK {
		t.Fatalf("run deploy before the change: status = %d", rec.Code)
	}

	code, body := changeKey(t, id, adminUser, url.Values{"name": {" tests "}, "scope": {"read"}, "job": {"nightly"}})
	if code != http.StatusOK {
		t.Fatalf("change: status = %d, body %q", code, body)
	}
	var returned APIKey
	if err := json.Unmarshal([]byte(body), &returned); err != nil {
		t.Fatalf("decode response %q: %v", body, err)
	}
	after := storedKey(t, id)
	for _, key := range []*APIKey{&returned, after} {
		if key.Name != "tests" || !slices.Equal(key.Scopes, []string{ScopeRead}) || !slices.Equal(key.Jobs, []string{"nightly"}) || key.AllJobs {
			t.Errorf("changed key = %+v, want tests with read on nightly", key)
		}
	}
	if !after.CreatedAt.Equal(before.CreatedAt) || after.ExpiresAt == nil || !after.ExpiresAt.Equal(*before.ExpiresAt) {
		t.Errorf("created %v, expires %v; want %v and %v as before", after.CreatedAt, after.ExpiresAt, before.CreatedAt, before.ExpiresAt)
	}
	if after.UpdatedAt == nil || after.UpdatedBy != "" {
		t.Errorf("updatedAt %v, updatedBy %q; want a time and the admin password", after.UpdatedAt, after.UpdatedBy)
	}
	if strings.Contains(body, "ecret") {
		t.Errorf("the response has the secret: %s", body)
	}

	// The same token, with the new grant
	for _, tt := range []struct {
		method, target string
		want           int
	}{
		{"GET", "/api/job/nightly", http.StatusOK},
		{"GET", "/api/job/deploy", http.StatusForbidden},
		{"POST", "/api/job/nightly/run", http.StatusForbidden},
		{"POST", "/api/job/deploy/run", http.StatusForbidden},
	} {
		if rec := keyRequest(router, tt.method, tt.target, token, nil); rec.Code != tt.want {
			t.Errorf("%s %s after the change: status = %d, want %d", tt.method, tt.target, rec.Code, tt.want)
		}
	}
}

// A change can't add a scope, write included: the token stays the same, so
// that needs a new key
func TestAPIKeyChangeCantAddScope(t *testing.T) {
	newAPIKeyTestEnv(t)
	token := createTestKey(t, url.Values{"name": {"reader"}, "scope": {"read"}, "allJobs": {"true"}})
	id := keyIDOf(token)
	for _, form := range []url.Values{
		{"name": {"reader"}, "scope": {"read", "run"}, "allJobs": {"true"}},
		{"name": {"reader"}, "scope": {"write"}, "allJobs": {"true"}},
	} {
		code, body := changeKey(t, id, adminUser, form)
		if code != http.StatusBadRequest || !strings.Contains(body, "can't gain a scope") {
			t.Errorf("adding %v: status = %d, body %q; want 400", form["scope"], code, body)
		}
	}
	if key := storedKey(t, id); !slices.Equal(key.Scopes, []string{ScopeRead}) || key.UpdatedAt != nil {
		t.Errorf("after refused changes: scopes %v, updatedAt %v; want read and never changed", key.Scopes, key.UpdatedAt)
	}

	// Removing write is a narrowing, and write's rule still holds for what
	// is kept
	writer := keyIDOf(createTestKey(t, url.Values{"name": {"writer"}, "scope": {"read", "write"}, "allJobs": {"true"}}))
	if code, body := changeKey(t, writer, adminUser, url.Values{"name": {"writer"}, "scope": {"write"}, "job": {"deploy"}}); code != http.StatusBadRequest {
		t.Errorf("write on one job: status = %d, body %q; want 400", code, body)
	}
	if code, body := changeKey(t, writer, adminUser, url.Values{"name": {"writer"}, "scope": {"read"}, "job": {"deploy"}}); code != http.StatusOK {
		t.Errorf("dropping write: status = %d, body %q; want 200", code, body)
	}
}

func TestAPIKeyChangeInvalid(t *testing.T) {
	newAPIKeyTestEnv(t)
	id := keyIDOf(createTestKey(t, url.Values{"name": {"ci"}, "scope": {"read"}, "allJobs": {"true"}}))
	for _, tt := range []struct {
		name string
		id   string
		form url.Values
		want int
	}{
		{"no name", id, url.Values{"scope": {"read"}, "allJobs": {"true"}}, http.StatusBadRequest},
		{"no scope", id, url.Values{"name": {"ci"}, "allJobs": {"true"}}, http.StatusBadRequest},
		{"no jobs", id, url.Values{"name": {"ci"}, "scope": {"read"}}, http.StatusBadRequest},
		{"unknown key", "000000000000", url.Values{"name": {"ci"}, "scope": {"read"}, "allJobs": {"true"}}, http.StatusNotFound},
	} {
		if code, body := changeKey(t, tt.id, adminUser, tt.form); code != tt.want {
			t.Errorf("%s: status = %d, body %q; want %d", tt.name, code, body, tt.want)
		}
	}
	if key := storedKey(t, id); key.Name != "ci" || !key.AllJobs || key.UpdatedAt != nil {
		t.Errorf("after invalid changes: %+v, want it unchanged", key)
	}
}

// A revoked key stays revoked: a change can't write it back
func TestAPIKeyChangeRevoked(t *testing.T) {
	newAPIKeyTestEnv(t)
	created := createKeyAs(t, adminUser, "gone")
	if rec := manageKeys(t, "DELETE", "/api/keys/"+created.Key.ID, adminUser, nil); rec.Code != http.StatusOK {
		t.Fatalf("revoke: status = %d", rec.Code)
	}
	if code, _ := changeKey(t, created.Key.ID, adminUser, url.Values{"name": {"back"}, "scope": {"read"}, "allJobs": {"true"}}); code != http.StatusNotFound {
		t.Errorf("changing a revoked key: status = %d, want 404", code)
	}
	if _, err := readAPIKey(created.Key.ID); err == nil {
		t.Error("the revoked key is back")
	}
}

// A change keeps the uses recorded before it
func TestAPIKeyChangeKeepsUses(t *testing.T) {
	newAPIKeyTestEnv(t)
	token := createTestKey(t, url.Values{"name": {"ci"}, "scope": {"read"}, "allJobs": {"true"}})
	id := keyIDOf(token)
	key, err := verifyAPIKey(token, time.Now())
	if err != nil {
		t.Fatalf("verify: %v", err)
	}
	if err := touchAPIKey(key, time.Now()); err != nil {
		t.Fatalf("touch: %v", err)
	}
	if code, body := changeKey(t, id, adminUser, url.Values{"name": {"ci"}, "scope": {"read"}, "job": {"deploy"}}); code != http.StatusOK {
		t.Fatalf("change: status = %d, body %q", code, body)
	}
	if after := storedKey(t, id); after.Uses != 1 || after.LastUsedAt == nil {
		t.Errorf("after the change: uses %d, last used %v; want 1 and a time", after.Uses, after.LastUsedAt)
	}
}

// A single sign-on user changes only their own keys, as with revoke
func TestAPIKeyChangeOwnership(t *testing.T) {
	newAPIKeyTestEnv(t)
	const alice, bob = "alice@example.com", "bob@example.com"
	created := createKeyAs(t, alice, "alice-ci")
	form := url.Values{"name": {"renamed"}, "scope": {"read"}, "job": {"deploy"}}
	if code, _ := changeKey(t, created.Key.ID, bob, form); code != http.StatusNotFound {
		t.Errorf("bob changing alice's key: status = %d, want 404", code)
	}
	if key := storedKey(t, created.Key.ID); key.Name != "alice-ci" {
		t.Errorf("after bob's change: name %q, want alice-ci", key.Name)
	}
	if code, body := changeKey(t, created.Key.ID, alice, form); code != http.StatusOK {
		t.Fatalf("alice changing her key: status = %d, body %q", code, body)
	}
	if key := storedKey(t, created.Key.ID); key.Name != "renamed" || key.UpdatedBy != alice || key.CreatedBy != alice {
		t.Errorf("after alice's change: %+v, want renamed, changed and created by alice", key)
	}
}

// A job added to a key must be one the groups that limit it allow: the
// groups of the SSO user who changes their key, or for the admin password,
// those of the key's creator. Only what is added is checked.
func TestAPIKeyChangeWithinGroups(t *testing.T) {
	router := newAPIKeyTestEnv(t)
	const alice = "alice@example.com"
	addTestGroup(t, "testers", Grant{Scopes: []string{ScopeRead, ScopeRun}, Patterns: []string{"test_*"}})
	aliceSession := loginInGroups(t, alice, "testers")
	rec := apiCall("POST", "/api/keys/", aliceSession, url.Values{
		"name": {"tests"}, "scope": {"read", "run"}, "job": {"test_api"}, "expiresInDays": {"0"},
	}, nil)
	var created NewAPIKeyData
	if err := json.Unmarshal(rec.Body.Bytes(), &created); rec.Code != http.StatusOK || err != nil {
		t.Fatalf("alice creating a key: status = %d, body %q", rec.Code, rec.Body)
	}
	id := created.Key.ID
	change := func(cookieUser string, form url.Values) (int, string) {
		t.Helper()
		cookie := aliceSession
		if cookieUser == adminUser {
			cookie = loginAs(t, adminUser)
		}
		rec := apiCall("POST", "/api/keys/"+id, cookie, form, nil)
		return rec.Code, strings.TrimSpace(rec.Body.String())
	}

	code, body := change(alice, url.Values{"name": {"tests"}, "scope": {"read"}, "job": {"test_api", "deploy"}})
	if code != http.StatusForbidden || body != "The key can't do more than you: your groups don't allow read on deploy" {
		t.Errorf("alice adding deploy: status = %d, body %q; want 403", code, body)
	}
	code, body = change(adminUser, url.Values{"name": {"tests"}, "scope": {"read"}, "job": {"deploy"}})
	if code != http.StatusForbidden || body != "The key can't do more than its creator: the groups of alice@example.com don't allow read on deploy" {
		t.Errorf("admin adding deploy to alice's key: status = %d, body %q; want 403", code, body)
	}
	if key := storedKey(t, id); !slices.Equal(key.Jobs, []string{"test_api"}) {
		t.Errorf("after refused changes: jobs %v, want test_api", key.Jobs)
	}

	// The groups lose run: the key keeps it in its grant, limited on every
	// request, and a change that adds nothing needs no check
	addTestGroup(t, "testers", Grant{Scopes: []string{ScopeRead}, Patterns: []string{"test_*"}})
	if code, body := change(alice, url.Values{"name": {"renamed"}, "scope": {"read", "run"}, "job": {"test_api"}}); code != http.StatusOK {
		t.Errorf("alice renaming her key: status = %d, body %q; want 200", code, body)
	}
	// A pattern is limited on every request, as when a key is created
	if code, body := change(alice, url.Values{"name": {"renamed"}, "scope": {"read"}, "pattern": {"*"}}); code != http.StatusOK {
		t.Fatalf("alice setting a pattern: status = %d, body %q; want 200", code, body)
	}
	if rec := keyRequest(router, "GET", "/api/job/deploy", created.Token, nil); rec.Code != http.StatusForbidden {
		t.Errorf("reading deploy with a * key of a tester: status = %d, want 403", rec.Code)
	}
	if rec := keyRequest(router, "GET", "/api/job/test_api", created.Token, nil); rec.Code != http.StatusOK {
		t.Errorf("reading test_api with a * key of a tester: status = %d, want 200", rec.Code)
	}
}

func TestCheckAPIKeyChange(t *testing.T) {
	key := &APIKey{Grant: Grant{Scopes: []string{ScopeRead, ScopeRun}, Jobs: []string{"deploy"}, Patterns: []string{"test_*"}}}
	bound := &Access{Grants: []Grant{{Scopes: []string{ScopeRead}, Jobs: []string{"nightly"}}}}
	for _, tt := range []struct {
		name   string
		grant  Grant
		bound  *Access
		status int
	}{
		{"the same grant", key.Grant, bound, 0},
		{"fewer scopes", Grant{Scopes: []string{ScopeRead}, Jobs: []string{"deploy"}}, bound, 0},
		{"a job a pattern covered", Grant{Scopes: []string{ScopeRun}, Jobs: []string{"test_api"}}, bound, 0},
		{"a job the bound allows", Grant{Scopes: []string{ScopeRead}, Jobs: []string{"nightly"}}, bound, 0},
		{"run on a job the bound only reads", Grant{Scopes: []string{ScopeRun}, Jobs: []string{"nightly"}}, bound, http.StatusForbidden},
		{"a job without a bound", Grant{Scopes: []string{ScopeRun}, Jobs: []string{"other"}}, nil, 0},
		{"a new scope", Grant{Scopes: []string{ScopeWrite}, AllJobs: true}, nil, http.StatusBadRequest},
	} {
		status, err := checkAPIKeyChange(key, &tt.grant, tt.bound, "the groups")
		if status != tt.status || (err == nil) != (tt.status == 0) {
			t.Errorf("%s: status %d, err %v; want %d", tt.name, status, err, tt.status)
		}
	}
}

func TestAuditKeyChange(t *testing.T) {
	newAuditTestEnv(t)
	id, token := createKeyFor(t, "bob@example.com", url.Values{"name": {"bob-ci"}, "scope": {"read", "run"}, "allJobs": {"true"}})
	events, raw := captureAudit(t)
	rec := apiCall("POST", "/api/keys/"+id, loginAs(t, adminUser), url.Values{"name": {"bob-tests"}, "scope": {"read"}, "job": {"deploy"}}, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("change: %d %s", rec.Code, rec.Body)
	}
	checkAuditEvent(t, onlyAuditEvent(t, events()), map[string]string{
		"event": "key.change", "outcome": "ok", "auth": "password", "key": id, "createdBy": "bob@example.com",
		"name": "bob-tests", "oldName": "bob-ci",
		"scopes": "read", "allJobs": "false", "jobs": `["deploy"]`, "patterns": "[]",
		"oldScopes": "read,run", "oldAllJobs": "true", "oldJobs": "", "oldPatterns": "",
	})
	_, secret, _ := parseAPIKeyToken(token)
	if strings.Contains(raw.String(), secret) {
		t.Errorf("the audit log has the key's secret: %s", raw)
	}
}

// A refused change is audited too, naming the key from the URL
func TestAuditKeyChangeRefused(t *testing.T) {
	newAuditTestEnv(t)
	id, _ := createKeyFor(t, "", url.Values{"name": {"ci"}, "scope": {"read"}, "allJobs": {"true"}})
	events, _ := captureAudit(t)
	rec := apiCall("POST", "/api/keys/"+id, loginAs(t, adminUser), url.Values{"name": {"ci"}, "scope": {"write"}, "allJobs": {"true"}}, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("adding write: %d %s, want 400", rec.Code, rec.Body)
	}
	checkAuditEvent(t, onlyAuditEvent(t, events()), map[string]string{
		"event": "key.change", "outcome": "failed", "key": id, "status": "400", "scopes": "",
	})
}
