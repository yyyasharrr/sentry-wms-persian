"""Development-only auth bypass: SENTRY_DISABLE_AUTH=true.

Covers the local-dev convenience switch that makes every @require_auth
route run as the first active ADMIN user without logging in. The tests
lock the safety properties so the switch cannot silently become a
production auth hole:

  - Default (unset / false): behaviour is unchanged (401 without token).
  - Enabled: @require_auth routes succeed with no cookie / bearer token.
  - The bypass only covers cookie/bearer user auth; @require_wms_token
    machine routes (/api/v1/events, ...) keep demanding a valid
    X-WMS-Token even while the bypass is active.
  - /api/auth/me reports auth_disabled=true and never forces a password
    change while the bypass is active.
  - Boot guard: create_app() refuses to start when SENTRY_DISABLE_AUTH
    is combined with FLASK_ENV=production.
  - A disabled-auth deployment with no active ADMIN user fails loudly
    (503) rather than silently degrading.
"""

import os
import sys

os.environ.setdefault("DATABASE_URL", "postgresql://sentry:sentry@localhost:5432/sentry")
os.environ.setdefault("JWT_SECRET", "NEVER_USE_THIS_IN_PRODUCTION_32!")
os.environ.setdefault("SENTRY_ENCRYPTION_KEY", "t5hPIEVn_O41qfiMqAiPEnwzQh68o3Es46YfSOBvEK8=")
os.environ.setdefault("SENTRY_TOKEN_PEPPER", "NEVER_USE_THIS_PEPPER_IN_PRODUCTION")

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest

from db_test_context import get_raw_connection


_NO_LOGIN_PREFIXES = ("/api/auth/login",)


# ── helpers ──────────────────────────────────────────────────────────────


def _raw():
    return get_raw_connection()


def _set_admin_must_change(value):
    conn = _raw()
    cur = conn.cursor()
    cur.execute(
        "UPDATE users SET must_change_password = %s WHERE username = 'admin'",
        (value,),
    )
    cur.close()


class TestDefaultBehaviorUnchanged:
    """SENTRY_DISABLE_AUTH unset: the bypass is a no-op."""

    def test_require_auth_still_401s_without_token(self, client, monkeypatch):
        monkeypatch.delenv("SENTRY_DISABLE_AUTH", raising=False)
        resp = client.get("/api/auth/me")
        assert resp.status_code == 401

    def test_falsey_values_do_not_enable_bypass(self, client, monkeypatch):
        for raw in ("", "false", "0", "no", "off", "  "):
            monkeypatch.setenv("SENTRY_DISABLE_AUTH", raw)
            resp = client.get("/api/auth/me")
            assert resp.status_code == 401, raw


class TestBypassEnabled:
    """SENTRY_DISABLE_AUTH=true: no session required, runs as ADMIN."""

    def test_me_without_token_returns_admin(self, client, monkeypatch):
        monkeypatch.setenv("SENTRY_DISABLE_AUTH", "true")
        resp = client.get("/api/auth/me")
        assert resp.status_code == 200
        data = resp.get_json()
        assert data["username"] == "admin"
        assert data["role"] == "ADMIN"
        assert data["auth_disabled"] is True
        # Every page / override granted (ADMIN sentinel).
        from constants import ALL_PAGE_KEYS, ALL_OVERRIDE_KEYS
        assert set(data["allowed_pages"]) == set(ALL_PAGE_KEYS)
        assert set(data["allowed_overrides"]) == set(ALL_OVERRIDE_KEYS)

    @pytest.mark.parametrize("raw", ["true", "TRUE", "1", "yes", " Yes "])
    def test_truthy_values_enable_bypass(self, client, monkeypatch, raw):
        monkeypatch.setenv("SENTRY_DISABLE_AUTH", raw)
        resp = client.get("/api/auth/me")
        assert resp.status_code == 200
        assert resp.get_json()["auth_disabled"] is True

    def test_must_change_password_is_never_forced_in_dev_mode(self, client, monkeypatch):
        monkeypatch.setenv("SENTRY_DISABLE_AUTH", "true")
        _set_admin_must_change(True)
        try:
            resp = client.get("/api/auth/me")
            assert resp.status_code == 200
            data = resp.get_json()
            assert data["must_change_password"] is False
        finally:
            _set_admin_must_change(False)

    def test_protected_admin_route_works_without_login(self, client, monkeypatch):
        monkeypatch.setenv("SENTRY_DISABLE_AUTH", "true")
        resp = client.get("/api/admin/warehouses")
        assert resp.status_code == 200
        assert "warehouses" in resp.get_json()

    def test_mutating_route_needs_no_csrf_in_dev_mode(self, client, monkeypatch):
        # Cookie-auth path would demand X-CSRF-Token on POST. The bypass
        # short-circuits before token/CSRF handling, so the call runs.
        monkeypatch.setenv("SENTRY_DISABLE_AUTH", "true")
        resp = client.post("/api/auth/refresh")
        assert resp.status_code == 200
        assert "token" in resp.get_json()

    def test_bypass_does_not_apply_to_wms_token_routes(self, client, monkeypatch):
        # Machine-to-machine /api/v1/* routes keep requiring a valid
        # X-WMS-Token even while the human-facing bypass is on.
        monkeypatch.setenv("SENTRY_DISABLE_AUTH", "true")
        resp = client.get("/api/v1/events/")
        assert resp.status_code == 401
        assert resp.get_json()["error"] == "invalid_token"

    def test_non_admin_first_active_user_does_not_grant_admin(self, client, monkeypatch):
        # The synthetic payload is built from an actual ADMIN row; a
        # deployment with only non-admin users must not silently
        # escalate them to admin.
        conn = _raw()
        cur = conn.cursor()
        cur.execute("UPDATE users SET is_active = FALSE WHERE role = 'ADMIN'")
        cur.close()
        monkeypatch.setenv("SENTRY_DISABLE_AUTH", "true")
        try:
            resp = client.get("/api/auth/me")
            assert resp.status_code == 503
            assert "no active admin" in resp.get_json()["error"].lower()
        finally:
            conn = _raw()
            cur = conn.cursor()
            cur.execute("UPDATE users SET is_active = TRUE WHERE role = 'ADMIN'")
            cur.close()


class TestBootGuardProduction:
    """create_app() refuses SENTRY_DISABLE_AUTH=true + FLASK_ENV=production."""

    def test_refuses_boot_in_production(self, monkeypatch):
        monkeypatch.setenv("SENTRY_DISABLE_AUTH", "true")
        monkeypatch.setenv("FLASK_ENV", "production")
        monkeypatch.setenv("API_BIND_HOST", "127.0.0.1")
        import app as app_module
        with pytest.raises(RuntimeError) as excinfo:
            app_module.create_app()
        msg = str(excinfo.value)
        assert "SENTRY_DISABLE_AUTH" in msg
        assert "production" in msg

    def test_allowed_in_development(self, monkeypatch):
        monkeypatch.setenv("SENTRY_DISABLE_AUTH", "true")
        monkeypatch.setenv("FLASK_ENV", "development")
        monkeypatch.setenv("API_BIND_HOST", "127.0.0.1")
        import app as app_module
        built = app_module.create_app()
        assert built.config["AUTH_DISABLED"] is True

    def test_default_env_reports_bypass_off(self, monkeypatch):
        monkeypatch.delenv("SENTRY_DISABLE_AUTH", raising=False)
        monkeypatch.setenv("FLASK_ENV", "development")
        monkeypatch.setenv("API_BIND_HOST", "127.0.0.1")
        import app as app_module
        built = app_module.create_app()
        assert built.config["AUTH_DISABLED"] is False
