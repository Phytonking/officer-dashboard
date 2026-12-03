package api

import (
	"bytes"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"officerdashboard/internal/cloudflare"
	"officerdashboard/internal/store"
)

func TestParseAccessMode(t *testing.T) {
	for raw, want := range map[string]cloudflare.AccessMode{
		"": cloudflare.AccessEnforce, "  ": cloudflare.AccessEnforce, "enforce": cloudflare.AccessEnforce,
		"report": cloudflare.AccessReport, " Report ": cloudflare.AccessReport, "OFF": cloudflare.AccessOff,
	} {
		if got, err := cloudflare.ParseAccessMode(raw); err != nil || got != want {
			t.Errorf("ParseAccessMode(%q) = %q, %v; want %q", raw, got, err, want)
		}
	}
	for _, raw := range []string{"on", "true", "1", "reporting", "enforced", "log"} {
		if _, err := cloudflare.ParseAccessMode(raw); err == nil || !strings.Contains(err.Error(), "CLOUDFLARE_ACCESS_MODE must be enforce, report or off") {
			t.Errorf("ParseAccessMode(%q) accepted or unclear: %v", raw, err)
		}
	}
}

// Off ignores the three settings entirely, even a partial or malformed set, so a key that
// `scripts/setup apply` writes back cannot turn verification on.
func TestAccessModeOffIgnoresTheSettings(t *testing.T) {
	for _, config := range [][3]string{{"test-team.cloudflareaccess.com", "aud", "service"}, {"team.cloudflareaccess.com", "", "service"}, {"evil.example", "aud", "aud"}, {"", "", ""}} {
		v, err := NewAccessVerifierMode(cloudflare.AccessOff, config[0], config[1], config[2])
		if v != nil || err != nil {
			t.Fatalf("off mode with %v gave a verifier (%v) or an error (%v)", config, v, err)
		}
		if v.Mode() != cloudflare.AccessOff || v.Enforcing() {
			t.Fatal("a nil verifier is not off")
		}
	}
	// With no verifier the server behaves as before verification existed.
	e := newEnv(t, func(c *Config) { c.Access = nil })
	expectStatus(t, "no assertion, off", e.get("/api/me", e.officer()), 200)
}

// Enforce and report validate the settings exactly as before; enforce is NewAccessVerifier.
func TestAccessModeEnforceAndReportValidateTheSettings(t *testing.T) {
	for _, mode := range []cloudflare.AccessMode{cloudflare.AccessEnforce, cloudflare.AccessReport} {
		if _, err := NewAccessVerifierMode(mode, "team.cloudflareaccess.com", "", "service"); err == nil {
			t.Errorf("%s accepted a partial set", mode)
		}
		v, err := NewAccessVerifierMode(mode, "", "", "")
		if v != nil || err != nil {
			t.Errorf("%s with nothing set: %v, %v", mode, v, err)
		}
		v, err = NewAccessVerifierMode(mode, "test-team.cloudflareaccess.com", "aud", "service")
		if err != nil || v.Mode() != mode || v.Enforcing() != (mode == cloudflare.AccessEnforce) {
			t.Errorf("%s: mode %q, enforcing %v, err %v", mode, v.Mode(), v.Enforcing(), err)
		}
	}
	if _, err := NewAccessVerifierMode("bogus", "test-team.cloudflareaccess.com", "aud", "service"); err == nil {
		t.Error("an unknown mode gave a verifier")
	}
	if v, _ := NewAccessVerifier("test-team.cloudflareaccess.com", "aud", "service"); v.Mode() != cloudflare.AccessEnforce || !v.Enforcing() {
		t.Error("NewAccessVerifier is not enforce")
	}
}

// Report mode verifies every assertion and logs each refusal exactly as enforce does, with
// mode=report, but lets the request through. A valid assertion's email is still captured;
// a refused one's never is.
func TestAccessReportModeLogsRefusalsButRefusesNothing(t *testing.T) {
	a := newAccessSigner(t)
	a.verifier.mode = cloudflare.AccessReport
	var logs bytes.Buffer
	e := newEnv(t, func(c *Config) {
		c.Access = a.verifier
		c.Log = slog.New(slog.NewTextHandler(&logs, nil))
	})
	expired := a.sign(captureAud, map[string]any{"email": "priya.refused@example.org", "sub": "s", "exp": testNow.Unix() - 61})
	expectStatus(t, "expired assertion, report", e.get("/api/me", through(e.officer(), expired)), 200)
	if got := accessEmailOf(e, "user-priya"); got != nil {
		t.Fatalf("a refused assertion's email was captured: %v", got)
	}
	if n := auditActions(e, "access_email.captured", "user-priya") + auditActions(e, "access_email.conflict", "user-priya"); n != 0 {
		t.Fatalf("%d capture audit rows from a refused assertion", n)
	}
	for _, want := range []string{"Cloudflare Access assertion refused", "reason=expired", "app=site", "mode=report"} {
		if !strings.Contains(logs.String(), want) {
			t.Fatalf("refusal log lacks %q:\n%s", want, logs.String())
		}
	}
	expectStatus(t, "no assertion, report", e.get("/api/me", e.officer()), 200)
	if !strings.Contains(logs.String(), "reason=missing_assertion") {
		t.Fatalf("missing assertion not logged:\n%s", logs.String())
	}
	// Application sessions are still required: report mode only stops Access refusing.
	expectStatus(t, "no session, report", e.get("/api/me", anon), 401)

	// A service path with the browser application's assertion is let through to the
	// service-token check, and logged against the services application.
	logs.Reset()
	gated := e.srv.withAccess(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if v := r.Context().Value(accessEmailKey{}); v != nil {
			t.Errorf("%s carried the email %v from a refused assertion", r.URL.Path, v)
		}
		w.WriteHeader(204)
	}))
	r := httptest.NewRequest("GET", "/api/agent/jobs", nil)
	r.Header.Set("Cf-Access-Jwt-Assertion", a.person("priya.signin@example.org"))
	w := httptest.NewRecorder()
	gated.ServeHTTP(w, r)
	if w.Code != 204 || !strings.Contains(logs.String(), "reason=wrong_audience") || !strings.Contains(logs.String(), "app=services") || !strings.Contains(logs.String(), "mode=report") {
		t.Fatalf("status %d, log:\n%s", w.Code, logs.String())
	}

	// A valid assertion is captured exactly as under enforce, and a tolerance is logged
	// with the mode.
	logs.Reset()
	e.mustOK(e.get("/api/me", through(e.officer(), a.sign(captureAud, map[string]any{"email": "priya.signin@example.org", "sub": "s", "iss": captureIssuer + "/"}))))
	if got := accessEmailOf(e, "user-priya"); got != "priya.signin@example.org" {
		t.Fatalf("report mode did not capture a verified email: %v", got)
	}
	if !strings.Contains(logs.String(), "tolerated=issuer_spelling") || !strings.Contains(logs.String(), "mode=report") {
		t.Fatalf("tolerance log lacks the mode:\n%s", logs.String())
	}
	if strings.Contains(logs.String(), "assertion refused") {
		t.Fatalf("a valid assertion logged a refusal:\n%s", logs.String())
	}

	// Report mode is not verification for the email rules (a request may carry no
	// assertion): organization setup lets the owner type the address, as with it off.
	if (&Ctx{S: e.srv}).signInEmailDTO(&store.User{}).Verified {
		t.Fatal("report mode claimed verified sign-in emails")
	}
	a.verifier.mode = cloudflare.AccessEnforce
	if !(&Ctx{S: e.srv}).signInEmailDTO(&store.User{}).Verified {
		t.Fatal("enforce mode did not claim verified sign-in emails")
	}
}

// Enforce is unchanged: the same refusal is a 401, logged with mode=enforce.
func TestAccessEnforceModeStillRefuses(t *testing.T) {
	a := newAccessSigner(t)
	var logs bytes.Buffer
	e := newEnv(t, func(c *Config) {
		c.Access = a.verifier
		c.Log = slog.New(slog.NewTextHandler(&logs, nil))
	})
	expired := a.sign(captureAud, map[string]any{"email": "priya.refused@example.org", "sub": "s", "exp": testNow.Unix() - 61})
	expectStatus(t, "expired assertion, enforce", e.get("/api/me", through(e.officer(), expired)), 401)
	expectStatus(t, "no assertion, enforce", e.get("/api/me", e.officer()), 401)
	if !strings.Contains(logs.String(), "reason=expired") || !strings.Contains(logs.String(), "mode=enforce") {
		t.Fatalf("refusal log:\n%s", logs.String())
	}
	expectStatus(t, "valid assertion, enforce", e.get("/api/me", through(e.officer(), a.person("priya.signin@example.org"))), 200)
}
