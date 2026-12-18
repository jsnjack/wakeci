package main

import (
	_ "embed"
	"net/http"
)

// agentGuide tells agents and scripts how to use the API, at /llms.txt
//
//go:embed llms.txt
var agentGuide []byte

// HandleAgentGuide serves the guide for agents. It is public, and also
// served to requests with an API key.
func HandleAgentGuide(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
	writeBody(requestLogger(r), w, agentGuide)
}

// jobSyntax is the annotated job file: every key a job file can have, with
// comments. Agents read it at /docs/job.yaml, people on the Help page.
//
//go:embed job.yaml
var jobSyntax []byte

// HandleJobSyntax serves the annotated job file. It is public, and also
// served to requests with an API key. Plain text, so a browser shows it.
func HandleJobSyntax(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	writeBody(requestLogger(r), w, jobSyntax)
}
