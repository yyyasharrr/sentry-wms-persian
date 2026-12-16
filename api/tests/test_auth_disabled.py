"""TEMPORARY dev switch: SENTRY_AUTH_DISABLED=true bypasses @require_auth.

When the flag is on, @require_auth routes run as the first active ADMIN
without any cookie, bearer token, or CSRF header. The boot guard in
api/app.py refuses to start when the flag is combined with
FLASK_ENV=production so it cannot accidentally reach a real deployment.
"""

import os

import pytest


class TestAuthDisabledFlag:
    def test_disabled_flag_lets_unauthenticated_request_through(self, client, monkeypatch):
        monkeypatch.setenv("SENTRY_AUTH_DISABLED", "true")
        # No cookies, no Authorization header -> normally 401.
        resp = client.get("/api/admin/warehouses")
        assert resp.status_code == 200

    def test_disabled_flag_skips_csrf_on_mutations(self, client, monkeypatch):
        monkeypatch.setenv("SENTRY_AUTH_DISABLED", "true")
        # No sentry_csrf cookie and no X-CSRF-Token header. The route is a
        # POST; without the flag this is 401/403.
        resp = client.post("/api/auth/refresh")
        assert resp.status_code == 200

    def test_auth_me_reports_disabled_flag(self, client, monkeypatch):
        monkeypatch.setenv("SENTRY_AUTH_DISABLED", "true")
        resp = client.get("/api/auth/me")
        assert resp.status_code == 200
        data = resp.get_json()
        assert data["auth_disabled"] is True
        assert data["role"] == "ADMIN"
        assert data["must_change_password"] is False

    def test_unset_flag_preserves_normal_auth(self, client, monkeypatch):
        monkeypatch.delenv("SENTRY_AUTH_DISABLED", raising=False)
        resp = client.get("/api/admin/warehouses")
        assert resp.status_code == 401

    def test_false_value_does_not_disable(self, client, monkeypatch):
        monkeypatch.setenv("SENTRY_AUTH_DISABLED", "false")
        resp = client.get("/api/admin/warehouses")
        assert resp.status_code == 401

    def test_boot_refuses_when_combined_with_production(self, monkeypatch):
        from app import create_app

        monkeypatch.setenv("SENTRY_AUTH_DISABLED", "true")
        monkeypatch.setenv("FLASK_ENV", "production")
        with pytest.raises(RuntimeError, match="SENTRY_AUTH_DISABLED"):
            create_app()

    def test_boot_allows_in_development(self, monkeypatch):
        from app import create_app

        monkeypatch.setenv("SENTRY_AUTH_DISABLED", "true")
        monkeypatch.setenv("FLASK_ENV", "development")
        # Must not raise.
        create_app()
