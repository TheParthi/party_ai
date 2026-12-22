"""Operator commands: ``python -m app.cli <command>``."""

import argparse
import json
import sys
from pathlib import Path

from pydantic import SecretStr, ValidationError

from app.core.config import Environment, Settings, get_settings


def serve(args: argparse.Namespace) -> None:
    import uvicorn

    uvicorn.run(
        "app.main:create_app",
        factory=True,
        host=args.host,
        port=args.port or get_settings().backend_port,
        reload=args.reload,
        reload_dirs=["app"] if args.reload else None,
        access_log=False,
        server_header=False,
        log_config=None,
    )


def openapi(args: argparse.Namespace) -> None:
    """Write the API schema. Needs no environment and no database."""
    from app.main import create_app

    settings = Settings(
        environment=Environment.TEST,
        database_url=SecretStr("postgresql+asyncpg://unused/unused"),
        jwt_secret=SecretStr("schema-generation-only-" + "x" * 32),
    )
    Path(args.output).write_text(json.dumps(create_app(settings).openapi(), indent=2), encoding="utf-8")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(required=True)

    command = commands.add_parser("serve", help="run the API server")
    command.add_argument("--host", default="127.0.0.1")
    command.add_argument("--port", type=int)
    command.add_argument("--reload", action="store_true")
    command.set_defaults(run=serve)

    command = commands.add_parser("openapi", help="write the OpenAPI schema to a file")
    command.add_argument("output")
    command.set_defaults(run=openapi)
    return parser


def main() -> None:
    args = build_parser().parse_args()
    try:
        args.run(args)
    except ValidationError as exc:
        print("Configuration is not valid:", file=sys.stderr)
        for error in exc.errors():
            name = ".".join(str(part) for part in error["loc"]).upper() or "SETTINGS"
            print(f"  {name}: {error['msg']}", file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
