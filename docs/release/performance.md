# Performance

Measured on 23 December 2026 on the development laptop: Ryzen 7 5800HS, 16 GB of memory of which about 2 GB were free, Windows 11, other programs
running. A scripted provider answers at once, so these are the times that QuickAssist itself adds. Repeat it with `npm run measure`.

| What | Result |
|---|---|
| A small request to the backend | Half within 30 ms, 95% within 31 ms |
| First words of an answer | Half within 48 ms, 95% within 57 ms, plus the provider's time |
| The same with 25 people at once, one process | Half within 439 ms, 95% within 706 ms; 31 complete answers a second; no error, and every answer has its usage record |
| Windows application, from start to the sign-in form | Half within 0.6 s, slowest of five 1.2 s |
| Windows application, doing nothing | 93 MB with WebView2, 0.9% of one processor core |
| Shortcut to the panel (phase 10) | 64 to 125 ms |
| Confirming a captured area to its preview | 242 ms (phase 9, visible screen) |
| Extension, opening the panel | First content after 48 to 80 ms, 19 MB of memory (phase 8) |
| Speech to text, questions in meetings | [Speech engine](../meetings/speech-engine.md#measurements) |
| Backend while two sources are recognized | 371 MB; 58 seconds of sound take 1.5 s of work |

**Not measured:** a real provider, a server on the internet, and use over days.

## Interruptions

| Event | What happens | Tested by |
|---|---|---|
| The network breaks | The program says so, keeps what was typed, and comes back by itself | `1-session.mjs` |
| It breaks during a meeting | The text stays; listening goes on after reconnecting | `5-meeting.mjs` |
| A provider fails, is slow or limits requests | Another try, then the next model | `test_answers.py`, `test_streaming.py` |
| It breaks off in the middle of an answer | What arrived stays, marked as unfinished | `test_streaming.py` |
| The user stops, or closes the client | The provider's request is ended too | `2-ask.mjs`, `test_streaming.py` |
| The database is gone | Clear errors; the process stays and recovers | `test_system.py` |
| The browser or the program restarts | Session and conversations are there | `1-session.mjs`, both |
