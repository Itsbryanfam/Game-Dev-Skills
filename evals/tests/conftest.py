import pytest


@pytest.fixture(autouse=True)
def empty_store(tmp_path_factory, monkeypatch):
    """Tests dispatch as if no store were mounted; the real mount holds other agents' files."""
    monkeypatch.setenv("EVALS_STORE_ROOT", str(tmp_path_factory.mktemp("stores")))
