"""Emails, sent through the SMTP server of whoever runs Party."""

import asyncio
import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid

from app.core.config import Settings
from app.schemas.admin import MailProblem, MailStatus

logger = logging.getLogger(__name__)

TIMEOUT = 15
TLS_FROM_THE_START = 465
THIS_COMPUTER = {"localhost", "127.0.0.1", "::1"}
"""The only place where a password may travel without encryption."""


class Mail:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    @property
    def is_set_up(self) -> bool:
        return bool(self._settings.mail_host)

    async def send(self, to: str, subject: str, text: str) -> bool:
        """Whether the server took it. Why not is in the log, without the address."""
        message = EmailMessage()
        message["From"] = formataddr(("Party", self._settings.mail_from))
        message["To"] = to
        message["Subject"] = subject
        message["Date"] = formatdate()
        message["Message-ID"] = make_msgid(domain=self._settings.mail_from.rpartition("@")[2])
        message["Auto-Submitted"] = "auto-generated"  # keeps notes about holidays from coming back
        message.set_content(text)
        return await asyncio.to_thread(self._talk, message) is None

    async def status(self) -> MailStatus:
        """For administrators: signs in to the server without sending anything."""
        problem = await asyncio.to_thread(self._talk, None) if self.is_set_up else None
        return MailStatus(is_set_up=self.is_set_up, sender=self._settings.mail_from, problem=problem)

    def _talk(self, message: EmailMessage | None) -> MailProblem | None:
        try:
            with self._connect() as server:
                self._sign_in(server)
                if message:
                    server.send_message(message)
        except (OSError, smtplib.SMTPException) as error:
            refused = isinstance(error, smtplib.SMTPAuthenticationError | smtplib.SMTPResponseException)
            reason = {"error_type": type(error).__name__, "smtp_code": getattr(error, "smtp_code", None)}
            logger.error("mail_failed", extra=reason)
            return MailProblem.REFUSED if refused else MailProblem.NOT_REACHED
        return None

    def _connect(self) -> smtplib.SMTP:
        host, port = self._settings.mail_host, self._settings.mail_port
        if port == TLS_FROM_THE_START:
            return smtplib.SMTP_SSL(host, port, timeout=TIMEOUT, context=ssl.create_default_context())
        return smtplib.SMTP(host, port, timeout=TIMEOUT)

    def _sign_in(self, server: smtplib.SMTP) -> None:
        settings = self._settings
        if settings.mail_port != TLS_FROM_THE_START and settings.mail_host not in THIS_COMPUTER:
            server.starttls(context=ssl.create_default_context())
        if settings.mail_user:
            server.login(settings.mail_user, settings.mail_password.get_secret_value())
