"""Operator commands: ``python -m app.cli <command>``."""

import argparse
import asyncio
import getpass
import json
import os
import sys
from pathlib import Path

from pydantic import BaseModel, SecretStr, ValidationError

from app.core.config import Environment, Settings, get_settings
from app.core.errors import AppError
from app.schemas.common import Email, Name, NewPassword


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


class NewAdmin(BaseModel):
    email: Email
    full_name: Name
    password: NewPassword


def create_admin(args: argparse.Namespace) -> None:
    """Create a super administrator. The password is never taken from the command line."""
    password = os.environ.get("QA_ADMIN_PASSWORD")
    if password is None:
        password = getpass.getpass("Password (at least 12 characters): ")
        if getpass.getpass("Repeat the password: ") != password:
            sys.exit("The passwords do not match.")
    admin = NewAdmin(email=args.email, full_name=args.name, password=password)

    async def run() -> None:
        from app.db.session import create_engine, create_session_factory
        from app.models.enums import RoleName
        from app.services.users import create_user

        engine = create_engine(get_settings())
        async with create_session_factory(engine).begin() as session:
            await create_user(session, **admin.model_dump(), role=RoleName.SUPER_ADMIN)
        await engine.dispose()

    asyncio.run(run())
    print(f"Created super administrator {admin.email}.")


class Person(BaseModel):
    email: Email


async def lift_limits_of(email: str) -> bool:
    """True when the account had to be made."""
    from sqlalchemy import select

    from app.db.session import create_engine, create_session_factory
    from app.models import User
    from app.models.enums import Product, RoleName
    from app.schemas.plans import GrantInput
    from app.services.audit import Actor
    from app.services.plans import give, user_access
    from app.services.users import create_user

    engine = create_engine(get_settings())
    async with create_session_factory(engine)() as session:
        user = await session.scalar(select(User).where(User.email == email))
        is_new = user is None
        if user is None:
            # Without a password: whoever signs in to this address with Google gets it.
            name = email.partition("@")[0]
            user = await create_user(session, email=email, full_name=name, password=None, role=RoleName.USER)
            await session.commit()
        given = {one.product for one in (await user_access(session, user.id)).grants if one.is_unlimited}
        for product in {*Product} - given:
            values = GrantInput(product=product, is_unlimited=True, note="Given on the server")
            await give(session, Actor(), user.id, values)
    await engine.dispose()
    return is_new


def lift_limits(args: argparse.Namespace) -> None:
    """Give one person both products without limits, as "Give extra" in the admin panel does."""
    is_new = asyncio.run(lift_limits_of(Person(email=args.email).email))
    found = "Made the account, to be used with Google" if is_new else "The account exists"
    print(f"{found}. Nothing is limited for it in the extension and the Windows app.")


def rewrap_credentials(_: argparse.Namespace) -> None:
    """After adding a new first key to CREDENTIAL_ENCRYPTION_KEYS, move stored credentials to it."""

    async def run() -> int:
        from app.main import create_app

        app = create_app()
        async with app.router.lifespan_context(app), app.state.sessions() as session:
            count: int = await app.state.providers.rewrap_all(session)
        return count

    print(f"Credentials now protected by the current key: {asyncio.run(run())}.")


def install_speech(args: argparse.Namespace) -> None:
    """Download a speech model. Needs no database."""
    from app.speech.models import MODELS, InstallError, install, is_installed

    folder, model = get_settings().speech_model_dir, MODELS[args.model]
    if is_installed(folder, model):
        print(f"{model.name} is already installed.")
        return
    print(f"{model.name} ({model.licence}), {model.size / 1e6:.0f} MB, to {folder}")
    shown = 0

    def report(received: int) -> None:
        nonlocal shown
        if (percent := received * 100 // model.size) >= shown + 10:
            shown = percent
            print(f"  {percent}%", flush=True)

    try:
        install(folder, model, report)
    except InstallError as exc:
        sys.exit(str(exc))
    print("Installed. Restart the backend to use it.")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    commands = parser.add_subparsers(required=True)

    command = commands.add_parser("serve", help="run the API server")
    command.add_argument("--host", default="127.0.0.1")
    command.add_argument("--port", type=int)
    command.add_argument("--reload", action="store_true")
    command.set_defaults(run=serve)

    command = commands.add_parser("create-admin", help="create a super administrator")
    command.add_argument("--email", required=True)
    command.add_argument("--name", required=True)
    command.set_defaults(run=create_admin)

    command = commands.add_parser("lift-limits", help="let one person use both products without limits")
    command.add_argument("--email", required=True)
    command.set_defaults(run=lift_limits)

    command = commands.add_parser(
        "rewrap-credentials", help="move stored credentials to the current encryption key"
    )
    command.set_defaults(run=rewrap_credentials)

    command = commands.add_parser("install-speech", help="download a speech recognition model")
    command.add_argument(
        "--model",
        choices=["parakeet-600m-en", "parakeet-110m-en", "parakeet-600m-v3"],
        default="parakeet-600m-en",
    )
    command.set_defaults(run=install_speech)

    command = commands.add_parser("openapi", help="write the OpenAPI schema to a file")
    command.add_argument("output")
    command.set_defaults(run=openapi)
    return parser


def main() -> None:
    args = build_parser().parse_args()
    try:
        args.run(args)
    except ValidationError as exc:
        print("Some values are not valid:", file=sys.stderr)
        for error in exc.errors():
            name = ".".join(str(part) for part in error["loc"]).upper() or "SETTINGS"
            print(f"  {name}: {error['msg']}", file=sys.stderr)
        sys.exit(2)
    except AppError as exc:
        sys.exit(exc.message)


if __name__ == "__main__":
    main()
