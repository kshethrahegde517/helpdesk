"""Run the API server with the host and port from .env: `python -m app [--reload]`."""
import argparse
import sys

import uvicorn

from app.core.config import settings


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app", description="Run the Helpdesk API server.")
    parser.add_argument("--reload", action="store_true", help="restart when the code changes (development only)")
    args = parser.parse_args()

    if settings.port is None:
        sys.exit("PORT is not set. Add PORT=<number> to backend/.env.")

    uvicorn.run("app.main:app", host=settings.host, port=settings.port, reload=args.reload, proxy_headers=True)


if __name__ == "__main__":
    main()
