# Code is not executed

QuickAssist never compiles or runs code: not the user's, and not a model's. There is no endpoint, setting or hidden path that does.

## Why

Running code from users and models is safe only in a sandbox that isolates it completely. This installation
has none, and running it in or beside the backend would put provider keys, the database and other users' conversations within its reach.
What a sandbox would have to provide is in [coding-sandbox.md](../security/coding-sandbox.md).

## What happens instead

After an answer is complete, `app/ai/code_check.py` reads its code blocks with [tree-sitter](https://tree-sitter.github.io), a parser.
A parser only builds a tree of the text. It imports nothing, follows no includes and starts no process.

| Result | Meaning | In the panel |
|---|---|---|
| `SYNTAX_OK` | Parsed without an error | "Syntax checked. Not compiled or run." |
| `SYNTAX_ERROR` | The parser found an error near a line | "The code may have a syntax error near line 3." |
| `NOT_CHECKED` | No parser for this language, too long, or SQL the parser does not know | "Not compiled or run." |
| `is_incomplete` | A comment stands where code should be | "Part of the code is missing near line 7." |

Parsers exist for Java, Python, C, C++, JavaScript, TypeScript, SQL and Go. SQL differs between databases, so SQL that does not parse counts as
not checked instead of wrong. At most 10 blocks of up to 100,000 characters each are read.

**What it cannot find:** missing imports, wrong types, unknown names, wrong results, endless loops, unsafe code.

## No invented results

- Every coding template tells the model that it cannot run anything, must not claim that it did, and must call results "expected".
- Generated test cases are marked "Not executed".
- The panel adds its own line under every answer with code, whatever the model wrote.
- Usage records keep the result of the syntax check. There is no "passed" status.

A model can still break its instructions and claim a run. The line under the answer is the one to trust.
