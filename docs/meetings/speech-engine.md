# Speech engine

Speech becomes text on the Party server, with NVIDIA Parakeet through [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). It is a part of the
existing backend (`app/speech`). It writes text only; answers come from the usual AI orchestration.

```mermaid
flowchart LR
  tab[Tab or computer] --> client[Client: 16 kHz, pieces of 0.1 s]
  mic[Microphone] --> client
  client -->|WebSocket| vad[Voice detection<br/>Silero]
  vad -->|speech only| asr[Parakeet]
  asr --> partial[Partial text]
  asr --> final[Final text]
  final --> rules[Question rules]
  rules -->|only on request| ai[AI orchestration]
```

## Models

```sh
npm run speech:install                                  # English, 482 MB
npm run speech:install -- --model parakeet-110m-en      # English, 104 MB, for a small server
npm run speech:install -- --model parakeet-600m-v3      # 25 languages, 488 MB
```

Downloads are checked against fixed SHA-256 values and refused if they differ. Files go to `.models/speech` or `SPEECH_MODEL_DIR`, never into Git.

| | Parakeet TDT 0.6B v2 | Parakeet TDT-CTC 110M | Parakeet TDT 0.6B v3 |
|---|---|---|---|
| Languages | English | English | 25 European languages, recognized by the model itself |
| Download | 482 MB | 104 MB | 488 MB |
| Memory | 914 MB for the model and one source, measured on Windows | 310 MB in the same measurement. 371 MB for the whole backend with two sources, in the container | At least 2 GB, by the published requirement |
| Licence | CC BY 4.0: commercial use allowed, NVIDIA must be named | The same | The same |
| Wrong words, see below | 2.2% | 4.5% | Not measured |
| Recognizing a sentence | 252 ms with four threads | 90 ms with two threads | Not measured |
| State here | **Tested, the default** | **Tested** | **Can be installed, not tested**, because the development computer has too little free memory |

When several are installed, the first of this table is used, or the one in `SPEECH_MODEL`. Indian languages are in none.
Voice detection is Silero VAD (MIT), and sherpa-onnx is Apache 2.0.

## What was found out about Parakeet

| Question | Finding |
|---|---|
| Streaming | These two models take finished recordings only. Live text is made here: the sentence being spoken is recognized again and again until it ends |
| Real streaming models | NVIDIA has some of 460 to 500 MB in this format. They need several times the memory of the small one. Not used |
| Processor | Enough. See the measurements |
| Graphics card | sherpa-onnx has builds for CUDA. No gain was found documented for these compressed (int8) models, and it was not tested |
| Packaging | A Python package on the server. Clients contain no model, so the installer stays small |

## Behaviour

- **Silence** of 0.65 seconds ends a sentence; one that goes on is cut after 15 seconds. The text is already made during that silence, so nothing is left to do when it
  ends. If the person goes on speaking, that text was a partial one, and the sentence is recognized again as a whole.
- **The beginning:** 0.3 seconds from before the speech are recognized with it. Without them, soft first sounds were lost ("pl me" for "tell me"):
  the first word was wrong in 5 of 60 sentences that begin abruptly, and in none with them.
- **Real people:** 42 short clips of Indian university lectures (NPTEL, public). Given a whole clip, both models differ from the published text in about 18% of the
  words, much of it other spelling ("12" for "twelve") and mistakes of that text. Live, more was lost where speech is cut at pauses. With 0.65 instead of 0.5 seconds,
  a detector that hears softer speech and 0.3 seconds kept after each piece, the difference between live and whole fell from 11.5% to 9.3% on 18 clips that were not
  used to choose the numbers. This is a small sample.
- **Guesses are left out.** The larger model scores its own words. From noise, scraps of words or another language it writes things nobody said, with
  low scores. Below a mean of -0.3 (-0.5 for more than 8 tokens) nothing is shown. With -0.3, 63 of 65 made-up scraps disappeared, and none of 95 good sentences.
  The recordings were the ones the limit was chosen with, so calls may differ. The small model gives no scores.
- **Noise** without speech gives no text. The browser also reduces noise and echo of the microphone.
- **Buffering:** up to 20 seconds of sound may wait on the server. Beyond that the oldest is dropped and the user is told how much is missing.
  When it falls behind, partial texts are left out first.
- **A connection that stalls** for up to 3 seconds does not end a sentence: what was said meanwhile arrives at once, and the text follows. Until 26 December
  a gap of 0.9 seconds ended it, and through the internet words were lost ("Tell me about the M", "part of your project"). With a gap of 1.2 seconds in the
  middle of 8 sentences of computer voices, all 8 were cut and 11 of 70 words were wrong. Now none is cut, and 3 are wrong, as many as without a gap (110M).
- **Lost connection:** the client keeps recent sound, connects again and goes on. The text on screen stays.
- **One session for each user;** a new one ends the old one. `SPEECH_MAX_SESSIONS` limits all of them.
- **The session is checked every 30 seconds.** Signing out or being deactivated ends listening.

## Measurements

One development laptop (Ryzen 7 5800HS, two threads, 110M model) and the Windows voice, on 23 December 2026. People, accents and
rooms will be harder than this voice. Run it yourself: `pytest -m live tests/live/test_live_speech.py -s` in `apps/backend`.

| From | To | Time |
|---|---|---|
| Sound in the browser's tab | On the server | About 0.1 to 0.2 s, the difference between runs with and without the browser |
| Somebody begins to speak | First words on screen | 0.53 to 0.61 s |
| The sentence ends | Final text | 0.61 to 0.66 s, of which 0.5 s is waiting for silence (24 December). With the larger model and four threads, from the last word (26 December): 0.73 to 0.88 s in a call that goes on, 0.84 s when the computer falls silent at once, up to 1.4 s when a live text had just been started |
| | Recognizing alone | 42 to 151 ms for a sentence |
| Final text | Question found | Below 1 ms |
| Request for a suggestion | First words of it | **Not measured with a real provider.** With a scripted one that answers at once, about 0.1 s |
| The question ends | First useful answer | About 1 s and the provider's time, when suggestions are made at once |

**Both English models on the same recordings, 24 December 2026:** ten interview questions about software, two Indian English voices of Windows,
each one clear, quiet with noise, and cut off at its beginning (552 words). Many of the wrong words sound the same ("joint" for "join").
The voices are computer voices: people on calls are harder, and that was not measured.

| Noise below the voice (110M) | Wrong words |
|---|---|
| 20 dB, 10 dB | 0% |
| 5 dB | 4% |

## Protocol

`GET /api/v1/speech/stream` as a WebSocket. The API reference of the running backend lists every field.

1. The client sends `{"token": "…", "sources": ["MICROPHONE", "MEETING"]}` within ten seconds. The token is not in the address, because addresses are logged.
2. The server sends `ready`, or `problem` with a reason and closes.
3. The client sends sound as binary messages: one byte with the position of its source, then 16-bit samples, one channel, 16,000 a second, at most
   64,000 bytes. `{"command": "pause"}`, `resume` or `stop` control it.
4. The server sends `partial` and `final` texts with times, `question`, `behind` when sound was dropped, and `problem` before it closes.

`POST /api/v1/answer/meeting` suggests an answer. It uses the route for text, or the one for code when the question is about
programming and such a model is ready. Budgets, limits and usage records are the same as for every other question.
