"""Stands in for a mail server. It speaks SMTP, so the tests go through the real library."""

import base64
from collections.abc import Iterator
from contextlib import contextmanager
from email import message_from_bytes, policy
from email.message import EmailMessage
from socketserver import StreamRequestHandler, ThreadingTCPServer
from threading import Thread

USER = "help@party.example"
PASSWORD = "mail-password-0123"


class MailServer:
    def __init__(self) -> None:
        self.port = 0
        self.received: list[tuple[str, EmailMessage]] = []
        """The address each one was handed over for, and what was in it."""


@contextmanager
def mail_server() -> Iterator[MailServer]:
    state = MailServer()

    class Handler(StreamRequestHandler):
        def say(self, line: str) -> None:
            self.wfile.write(line.encode() + b"\r\n")

        def handle(self) -> None:
            self.say("220 stand-in")
            to, signed_in = "", False
            while line := self.rfile.readline().decode().strip():
                match line.split(" ")[0].upper():
                    case "EHLO":
                        self.say("250-stand-in")
                        self.say("250 AUTH PLAIN")
                    case "AUTH":
                        proof = base64.b64decode(line.split(" ")[2]).decode()
                        signed_in = proof == f"\0{USER}\0{PASSWORD}"
                        self.say("235 welcome" if signed_in else "535 wrong name or password")
                    case "RCPT" | "MAIL" if not signed_in:
                        self.say("530 sign in first")
                    case "RCPT":
                        to = line.partition("<")[2].partition(">")[0]
                        self.say("250 ok")
                    case "DATA":
                        self.say("354 go on")
                        lines = []
                        while (part := self.rfile.readline()) != b".\r\n":
                            lines.append(part.replace(b"\r\n", b"\n"))
                        message = message_from_bytes(b"".join(lines), policy=policy.default)
                        assert isinstance(message, EmailMessage)
                        state.received.append((to, message))
                        self.say("250 taken")
                    case "QUIT":
                        self.say("221 bye")
                        return
                    case _:
                        self.say("250 ok")

    with ThreadingTCPServer(("127.0.0.1", 0), Handler) as server:
        state.port = server.server_address[1]
        Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        yield state
        server.shutdown()
