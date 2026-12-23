import pytest

from auth import seed_users


def test_local_admin_is_created_with_hidden_prompt_and_loopback_endpoint(monkeypatch):
    created = {}
    password_prompts = []

    def fake_create(*args):
        created["args"] = args

    def fake_getpass(prompt):
        password_prompts.append(prompt)
        return "temporary-test-secret"

    monkeypatch.setattr(seed_users, "_create", fake_create)
    monkeypatch.setattr(seed_users.getpass, "getpass", fake_getpass)

    result = seed_users.main([
        "--local-admin",
        "--username", "admin",
        "--endpoint-url", "http://127.0.0.1:8001",
    ])

    assert result == 0
    assert created["args"][1:4] == ("admin", "temporary-test-secret", "admin")
    assert created["args"][-1] == "http://127.0.0.1:8001"
    assert len(password_prompts) == 2


def test_local_admin_rejects_non_loopback_endpoint():
    with pytest.raises(SystemExit) as error:
        seed_users.main([
            "--local-admin",
            "--username", "admin",
            "--endpoint-url", "http://192.168.1.10:8001",
        ])

    assert error.value.code == 2


def test_local_admin_requires_an_endpoint():
    with pytest.raises(SystemExit) as error:
        seed_users.main(["--local-admin", "--username", "admin"])

    assert error.value.code == 2


def test_ensure_local_admin_does_not_prompt_or_overwrite_existing_user(monkeypatch, capsys):
    def unexpected_call(*_args, **_kwargs):
        pytest.fail("Existing local administrator must not be changed.")

    monkeypatch.setattr(seed_users, "_local_admin_exists", lambda *_args: True)
    monkeypatch.setattr(seed_users, "_create", unexpected_call)
    monkeypatch.setattr(seed_users.getpass, "getpass", unexpected_call)

    result = seed_users.main([
        "--ensure-local-admin",
        "--username", "admin",
        "--endpoint-url", "http://127.0.0.1:8001",
    ])

    assert result == 0
    assert "already exists" in capsys.readouterr().out
