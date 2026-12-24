# Security audit

Made on 23 December 2026 for version 0.12.0 by the developers of the project: reading the code, automated tests, and a comparison of all dependencies with known
weaknesses. It is **not** an independent penetration test, which is still needed before the product is used by strangers.

Version 0.13.0 added the bar of the Windows application and three preferences. All automated tests of this list were run again; the reading and the comparison
of dependencies were not repeated, and no dependency was added.

Versions 0.15 to 0.18 added the website, accounts for everybody, plans, payments with Razorpay, links for forgotten passwords and deleting an account. How they are protected is in the
[security design](security-design.md), each with tests, and the dependencies were compared again for 0.18. Nobody has read all of it again as for this audit, so an outside test before
the website is public should begin there.

## Results

| Area | Checked | Result |
|---|---|---|
| Provider keys | Searched in every response, both clients' storage, logs, audit log and a database dump (`test_keys_never_leak…`, `1-session.mjs`, `6-complete.mjs`) | Not found outside the encrypted column |
| Tokens | Rotation, reuse of an old one, theft, CSRF, forged and expired tokens (`test_auth.py`, `test_security.py`) | Refused; reuse ends the session |
| Who may do what | `test_every_address_checks_who_asks` calls **every address of the API** without a session and as an ordinary user. A new address fails the test until it is protected | 401 and 403 everywhere, except the four public ones |
| Other people's data | Conversations, pictures and usage of another user | Not found (404) |
| Desktop session | Credential Manager only; no page can read a token or use the network (`1-session.mjs`) | Holds |
| Extension storage | Web pages cannot read it (`1-session.mjs` of the extension) | Holds |
| Files | Wrong types, damaged files, too many pixels, too large bodies, hidden data in pictures (`test_images.py`) | Refused or removed |
| Sound | Wrong format, too long, too much at once, no session, session ended meanwhile (`test_meeting.py`) | Refused, listening ends |
| Instructions hidden in pages, selections, errors and speech | They stay in the marked part and cannot close it (`test_a_page_cannot_leave_its_place`, `test_commands_…`) | Holds. **A model can still be fooled**, but it has no tools: it can only write text |
| Harmful web pages | Closed shadow root, clicks by scripts ignored, messages checked | Holds |
| Answers that contain HTML, scripts or pictures | Drawn as text; links open outside | Holds |
| Clipboard | Read only for Paste and after a shortcut, then put back. Native tests use a clipboard of their own | Holds |
| Temporary files | Neither client writes content to disk. The only temporary folder is that of the model download, and it is removed | Nothing left behind |
| Logs | Texts, speech, keys and passwords are looked for in the logs after requests | Not found |
| Secrets in the repository | `npm run secrets:check`, part of every check | Nothing found |

## Found and fixed in this phase

- The container's proxy did not pass WebSockets on, so listening could not work behind it.
- A new session could be refused for a second when the server's clock was set back. The time of issue is no longer checked; the end still is.
- Addresses were protected one by one, and tested one by one. Now a test covers all of them, including future ones.
- Conversations could not be given an end. An administrator can now set one.

## Dependencies

1,134 packages compared with the OSV database, last on 24 December 2026 for version 0.18.0. `npm audit`: 0.

| Package | Finding | Judgement |
|---|---|---|
| Pillow 13.0.0 | GHSA-rr9w-vmjp-9cg9, moderate: a division in `ImageMath` can end the process | Not reachable: Party does not use `ImageMath`. Update when a fixed version is out |
| glib 0.18.5 | RUSTSEC-2024-0429, moderate | Not in the Windows program. Tauri uses it on Linux |
| chrono, proc-macro-error, zbus_names, zvariant, zvariant_derive | No longer maintained | No known weakness, and not in the Windows program either |

## What remains

1. The installer is not signed, so nobody can check where it comes from.
2. No second factor for administrators.
3. Whoever controls the server can read conversations and decrypt keys.
4. Names of servers are checked before the connection and could change in between. Block private addresses in the network.
5. The extension's policy allows connections to any address, because the server can be changed.

Details: [known limitations](security-design.md#known-limitations).
