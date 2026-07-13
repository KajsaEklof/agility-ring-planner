package main

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"

	keyfunc "github.com/MicahParks/keyfunc/v3"
	"github.com/golang-jwt/jwt/v5"
)

type contextKey string

const (
	userIDKey contextKey = "userID"
	tokenKey  contextKey = "token"
	isAnonKey contextKey = "isAnon"
	planKey   contextKey = "plan"
)

// supabaseClaims matches the JWT issued by Supabase Auth.
// is_anonymous is present and true for sessions created via signInAnonymously().
// app_metadata.plan carries the entitlement ("beta"/"pro"; absent = free tier).
// It lives in app_metadata — not user_metadata — because only the server can
// write it (ADR 0004).
type supabaseClaims struct {
	jwt.RegisteredClaims
	Email       string `json:"email"`
	Role        string `json:"role"`
	IsAnonymous bool   `json:"is_anonymous"`
	AppMetadata struct {
		Plan string `json:"plan"`
	} `json:"app_metadata"`
}

var jwtKeyFunc jwt.Keyfunc

func initAuth() error {
	supabaseURL := strings.TrimRight(os.Getenv("SUPABASE_URL"), "/")
	if supabaseURL == "" {
		return fmt.Errorf("SUPABASE_URL not set")
	}
	jwksURL := supabaseURL + "/auth/v1/.well-known/jwks.json"
	k, err := keyfunc.NewDefault([]string{jwksURL})
	if err != nil {
		return fmt.Errorf("failed to initialise JWKS: %w", err)
	}
	jwtKeyFunc = k.Keyfunc
	log.Printf("auth: JWKS loaded from %s", jwksURL)
	return nil
}

func parseSupabaseToken(tokenStr string) (*supabaseClaims, error) {
	token, err := jwt.ParseWithClaims(tokenStr, &supabaseClaims{}, jwtKeyFunc)
	if err != nil {
		return nil, err
	}
	claims, ok := token.Claims.(*supabaseClaims)
	if !ok || !token.Valid {
		return nil, fmt.Errorf("invalid token")
	}
	return claims, nil
}

// requireAuth validates the Supabase JWT from the Authorization header and
// injects the user ID, raw token, and anonymous flag into the request context.
// The raw token is forwarded to Supabase PostgREST so RLS policies apply.
func requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth := r.Header.Get("Authorization")
		if !strings.HasPrefix(auth, "Bearer ") {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		tokenStr := strings.TrimPrefix(auth, "Bearer ")
		claims, err := parseSupabaseToken(tokenStr)
		if err != nil {
			log.Printf("requireAuth: token rejected: %v", err)
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		ctx := context.WithValue(r.Context(), userIDKey, claims.Subject)
		ctx = context.WithValue(ctx, tokenKey, tokenStr)
		ctx = context.WithValue(ctx, isAnonKey, claims.IsAnonymous)
		ctx = context.WithValue(ctx, planKey, claims.AppMetadata.Plan)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// isAnonymousRequest returns true when the request belongs to an anonymous session.
// Must be called after requireAuth has run.
func isAnonymousRequest(r *http.Request) bool {
	v, _ := r.Context().Value(isAnonKey).(bool)
	return v
}

// blockAnonymous rejects requests from anonymous sessions with a structured
// upgrade_required error. Must be chained after requireAuth.
func blockAnonymous(reason string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if isAnonymousRequest(r) {
				writeJSONStatus(w, http.StatusForbidden, upgradeRequired(reason))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// userPlan returns the session's plan claim: "beta", "pro", or "" for the free
// tier. Must be called after requireAuth has run.
func userPlan(r *http.Request) string {
	v, _ := r.Context().Value(planKey).(string)
	return v
}

// hasProPlan reports whether the session is entitled to pro features.
func hasProPlan(r *http.Request) bool {
	p := userPlan(r)
	return p == "beta" || p == "pro"
}

// requireProPlan rejects free-tier sessions with a structured upgrade_required
// error. For pro-only features (e.g. sharing). Must be chained after requireAuth.
func requireProPlan(reason string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !hasProPlan(r) {
				writeJSONStatus(w, http.StatusForbidden, upgradeRequired(reason))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
