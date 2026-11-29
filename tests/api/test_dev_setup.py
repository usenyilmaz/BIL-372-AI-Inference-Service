"""tools/dev_setup.py: .env oluşturma ve parola adımı (veritabanı gerekmez)."""
from tools import dev_setup


def test_env_is_created_from_example_with_local_defaults_and_a_secret(tmp_path):
    example = tmp_path / ".env.example"
    example.write_text("# yorum\nMYSQL_USER=ukus_app\nMYSQL_PWD=\nSESSION_SECRET=\nLLM_SLOTS=2\n", encoding="utf-8")
    env = tmp_path / ".env"
    assert dev_setup.ensure_env(env, example) is True
    values = dev_setup.read_env(env)
    assert values["MYSQL_USER"] == "root" and values["MYSQL_SETUP_USER"] == "root"
    assert values["CORS_ORIGINS"] == "https://usenyilmaz.github.io"
    assert len(values["SESSION_SECRET"]) >= 32 and values["LLM_SLOTS"] == "2"
    assert "# yorum" in env.read_text(encoding="utf-8")
    secret = values["SESSION_SECRET"]
    assert dev_setup.ensure_env(env, example) is False                      # var olan .env'e dokunmaz
    assert dev_setup.read_env(env)["SESSION_SECRET"] == secret


def test_password_is_asked_once_and_written_to_both_lines(tmp_path):
    env = tmp_path / ".env"
    env.write_text("MYSQL_PWD=\nMYSQL_SETUP_PWD=\n", encoding="utf-8")
    asked = []
    assert dev_setup.ensure_password(env, ask=lambda prompt: asked.append(prompt) or "s3cret", interactive=True)
    values = dev_setup.read_env(env)
    assert values["MYSQL_PWD"] == values["MYSQL_SETUP_PWD"] == "s3cret" and len(asked) == 1
    assert dev_setup.ensure_password(env, ask=lambda p: asked.append(p) or "x", interactive=True)   # artık sormaz
    assert len(asked) == 1


def test_one_filled_password_line_completes_the_other(tmp_path):
    env = tmp_path / ".env"
    env.write_text("MYSQL_PWD=abc\nMYSQL_SETUP_PWD=\n", encoding="utf-8")
    assert dev_setup.ensure_password(env, interactive=False)
    assert dev_setup.read_env(env)["MYSQL_SETUP_PWD"] == "abc"


def test_no_password_without_a_terminal_is_reported(tmp_path):
    env = tmp_path / ".env"
    env.write_text("MYSQL_PWD=\n", encoding="utf-8")
    assert dev_setup.ensure_password(env, interactive=False) is False
    assert dev_setup.ensure_password(env, ask=lambda p: "", interactive=True) is False
