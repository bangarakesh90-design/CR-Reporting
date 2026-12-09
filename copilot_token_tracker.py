"""
Copilot Token Consumption Tracker
===================================
Reads GitHub Copilot transcript files and estimates token usage per session /
per chat exchange. Shows context-window utilisation and remaining capacity.

Usage:
    python copilot_token_tracker.py               # interactive session picker
    python copilot_token_tracker.py --all         # summarise every session
    python copilot_token_tracker.py --session <id>  # specific session ID

Requirements: Python 3.9+
Optional:     pip install tiktoken   (better token estimates; falls back to
                                      ~4-chars-per-token heuristic if absent)
"""

import argparse
import glob
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

# ---------------------------------------------------------------------------
# Optional: tiktoken for accurate Claude/GPT-4 tokenisation
# ---------------------------------------------------------------------------
try:
    import tiktoken
    _ENC = tiktoken.get_encoding("o200k_base")   # same family as Claude Sonnet 4.6
    def count_tokens(text: str) -> int:
        return len(_ENC.encode(text))
    TOKEN_METHOD = "tiktoken (o200k_base)"
except ImportError:
    def count_tokens(text: str) -> int:          # fallback heuristic ~4 chars/token
        return max(1, len(text) // 4)
    TOKEN_METHOD = "heuristic (~4 chars / token)"

# ---------------------------------------------------------------------------
# Colours (Windows-safe via ANSI if terminal supports it)
# ---------------------------------------------------------------------------
def _ansi(code: str, text: str) -> str:
    if sys.stdout.isatty():
        return f"\033[{code}m{text}\033[0m"
    return text

BOLD   = lambda t: _ansi("1",    t)
CYAN   = lambda t: _ansi("36",   t)
GREEN  = lambda t: _ansi("32",   t)
YELLOW = lambda t: _ansi("33",   t)
RED    = lambda t: _ansi("31",   t)
DIM    = lambda t: _ansi("2",    t)

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------
APPDATA = os.environ.get("APPDATA", "")
WS_STORAGE = Path(APPDATA) / "Code" / "User" / "workspaceStorage"

def find_transcript_dirs() -> list[Path]:
    """Return all folders that contain GitHub Copilot transcripts."""
    return [
        p.parent
        for p in WS_STORAGE.glob("*/GitHub.copilot-chat/transcripts/*.jsonl")
    ]

def find_sessions() -> list[dict]:
    """Collect metadata for every known session across all workspaces."""
    seen: dict[str, dict] = {}
    for transcript_dir in WS_STORAGE.glob("*/GitHub.copilot-chat/transcripts/"):
        for f in transcript_dir.glob("*.jsonl"):
            sid = f.stem
            if sid in seen:
                continue
            # try to read session.start for metadata
            agent = ""
            start_time = ""
            try:
                with open(f, encoding="utf-8") as fh:
                    for line in fh:
                        obj = json.loads(line)
                        if obj.get("type") == "session.start":
                            start_time = obj.get("timestamp", "")
                        if obj.get("type") == "user.message" and not agent:
                            pass  # no agent field in transcript; read from debug log
            except Exception:
                pass

            # try to get agent name from sibling debug-log models.json
            models_file = (
                f.parent.parent / "debug-logs" / sid / "models.json"
            )
            model_name = "Unknown"
            context_max = 200_000
            max_output  = 64_000
            if models_file.exists():
                try:
                    with open(models_file, encoding="utf-8") as mf:
                        models = json.load(mf)
                    # use first chat model as active model
                    for m in models:
                        if m.get("capabilities", {}).get("type") == "chat":
                            model_name  = m.get("name", model_name)
                            lims        = m["capabilities"].get("limits", {})
                            context_max = lims.get("max_context_window_tokens", context_max)
                            max_output  = lims.get("max_output_tokens", max_output)
                            break
                except Exception:
                    pass

            seen[sid] = {
                "session_id":  sid,
                "transcript":  f,
                "models_file": models_file,
                "start_time":  start_time,
                "model_name":  model_name,
                "context_max": context_max,
                "max_output":  max_output,
            }
    return sorted(seen.values(), key=lambda x: x["start_time"])

# ---------------------------------------------------------------------------
# Transcript parsing
# ---------------------------------------------------------------------------
def _text_of(event: dict) -> str:
    """Extract all text from a transcript event."""
    parts: list[str] = []
    data = event.get("data", {})
    t    = event.get("type", "")

    if t == "user.message":
        parts.append(data.get("content", ""))
        for att in data.get("attachments", []):
            parts.append(att.get("content", att.get("value", "")))

    elif t == "assistant.message":
        parts.append(data.get("content", ""))
        parts.append(data.get("reasoningText", ""))
        for tr in data.get("toolRequests", []):
            parts.append(tr.get("name", ""))
            parts.append(tr.get("arguments", ""))

    elif t == "tool.execution_complete":
        result = data.get("result", "")
        if isinstance(result, str):
            parts.append(result)
        elif isinstance(result, dict):
            parts.append(json.dumps(result))

    return " ".join(p for p in parts if p)


def parse_session(session: dict) -> list[dict]:
    """
    Return a list of chat exchanges, each with:
        user_prompt, user_tokens,
        assistant_content, tool_content, assistant_tokens,
        total_tokens, timestamp
    """
    events: list[dict] = []
    try:
        with open(session["transcript"], encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    try:
                        events.append(json.loads(line))
                    except json.JSONDecodeError:
                        pass
    except Exception as e:
        print(RED(f"  Could not read transcript: {e}"))
        return []

    exchanges: list[dict] = []
    current_user_text    = ""
    current_user_ts      = ""
    current_asst_text    = ""
    current_tool_text    = ""
    in_exchange          = False

    for ev in events:
        t = ev.get("type", "")

        if t == "user.message":
            # flush previous exchange if open
            if in_exchange:
                asst_tok = count_tokens(current_asst_text + " " + current_tool_text)
                user_tok = count_tokens(current_user_text)
                exchanges.append({
                    "user_prompt":       current_user_text,
                    "user_tokens":       user_tok,
                    "assistant_content": current_asst_text,
                    "tool_content":      current_tool_text,
                    "assistant_tokens":  asst_tok,
                    "total_tokens":      user_tok + asst_tok,
                    "timestamp":         current_user_ts,
                })
            current_user_text = _text_of(ev)
            current_user_ts   = ev.get("timestamp", "")
            current_asst_text = ""
            current_tool_text = ""
            in_exchange       = True

        elif t == "assistant.message" and in_exchange:
            current_asst_text += " " + _text_of(ev)

        elif t == "tool.execution_complete" and in_exchange:
            current_tool_text += " " + _text_of(ev)

    # flush last exchange
    if in_exchange and current_user_text:
        asst_tok = count_tokens(current_asst_text + " " + current_tool_text)
        user_tok = count_tokens(current_user_text)
        exchanges.append({
            "user_prompt":       current_user_text,
            "user_tokens":       user_tok,
            "assistant_content": current_asst_text,
            "tool_content":      current_tool_text,
            "assistant_tokens":  asst_tok,
            "total_tokens":      user_tok + asst_tok,
            "timestamp":         current_user_ts,
        })

    return exchanges

# ---------------------------------------------------------------------------
# Display helpers
# ---------------------------------------------------------------------------
BAR_WIDTH = 40

def _bar(used: int, total: int) -> str:
    pct    = min(1.0, used / max(1, total))
    filled = int(pct * BAR_WIDTH)
    empty  = BAR_WIDTH - filled
    color  = GREEN if pct < 0.5 else (YELLOW if pct < 0.8 else RED)
    bar    = color("█" * filled) + DIM("░" * empty)
    return f"[{bar}] {pct*100:.1f}%"


def _fmt_ts(ts: str) -> str:
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        return dt.astimezone().strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return ts


def _short(text: str, n: int = 72) -> str:
    text = text.strip().replace("\n", " ")
    return text[:n] + "…" if len(text) > n else text


# ---------------------------------------------------------------------------
# Reports
# ---------------------------------------------------------------------------
def report_session(session: dict, verbose: bool = True) -> None:
    exchanges  = parse_session(session)
    context_max = session["context_max"]
    max_output  = session["max_output"]

    print()
    print(BOLD("═" * 72))
    print(BOLD(f"  Session: {session['session_id']}"))
    print(f"  Model  : {CYAN(session['model_name'])}")
    if session["start_time"]:
        print(f"  Started: {_fmt_ts(session['start_time'])}")
    print(f"  Context window : {context_max:,} tokens  │  Max output: {max_output:,} tokens")
    print(BOLD("─" * 72))

    if not exchanges:
        print(DIM("  No chat exchanges found in this session."))
        return

    session_total_tokens = sum(e["total_tokens"] for e in exchanges)

    # ── Per-exchange table ──────────────────────────────────────────────────
    cumulative = 0
    print(f"  {'#':>3}  {'Timestamp':<20}  {'User':>6}  {'Asst':>7}  {'Turn':>6}  {'Cumul':>7}  Prompt")
    print(f"  {'─'*3}  {'─'*20}  {'─'*6}  {'─'*7}  {'─'*6}  {'─'*7}  {'─'*30}")

    for i, ex in enumerate(exchanges, 1):
        cumulative += ex["total_tokens"]
        ts   = _fmt_ts(ex["timestamp"])
        user = ex["user_tokens"]
        asst = ex["assistant_tokens"]
        tot  = ex["total_tokens"]
        prompt_short = _short(ex["user_prompt"], 36)
        row = (
            f"  {i:>3}  {ts:<20}  {user:>6,}  {asst:>7,}  {tot:>6,}  "
            f"{cumulative:>7,}  {DIM(prompt_short)}"
        )
        print(row)

    # ── Totals ───────────────────────────────────────────────────────────────
    print(BOLD("─" * 72))
    print(f"  Total tokens consumed this session : {CYAN(f'{session_total_tokens:,}')}")
    remaining = max(0, context_max - session_total_tokens)
    print(f"  Remaining context capacity         : {GREEN(f'{remaining:,}')} / {context_max:,}")
    print(f"  Context utilisation  {_bar(session_total_tokens, context_max)}")
    print(f"  Token estimation method: {DIM(TOKEN_METHOD)}")
    print()


def report_all(sessions: list[dict]) -> None:
    print()
    print(BOLD("╔══ COPILOT TOKEN TRACKER — ALL SESSIONS ══════════════════════════╗"))
    grand_total = 0
    for s in sessions:
        exchanges = parse_session(s)
        total     = sum(e["total_tokens"] for e in exchanges)
        grand_total += total
        n_turns   = len(exchanges)
        ts        = _fmt_ts(s["start_time"]) if s["start_time"] else "unknown"
        remaining = max(0, s["context_max"] - total)
        print(f"\n  {DIM(s['session_id'][:8])}… │ {CYAN(s['model_name'][:28]):<30} │ "
              f"{ts} │ {n_turns:>3} turns │ {total:>7,} tok │ {remaining:>7,} remaining")
        print(f"           {_bar(total, s['context_max'])}")
    print()
    print(BOLD(f"  Grand total across all sessions: {CYAN(f'{grand_total:,}')} tokens"))
    print()


# ---------------------------------------------------------------------------
# Interactive session picker
# ---------------------------------------------------------------------------
def pick_session(sessions: list[dict]) -> dict | None:
    if not sessions:
        print(RED("No Copilot sessions found."))
        return None

    print(BOLD("\n  Available sessions:\n"))
    for i, s in enumerate(sessions, 1):
        ts = _fmt_ts(s["start_time"]) if s["start_time"] else "unknown"
        print(f"  [{i:>2}] {DIM(s['session_id'][:8])}…  {ts}  {CYAN(s['model_name'])}")

    print()
    try:
        raw = input("  Select session number (or 'a' for all, 'q' to quit): ").strip()
    except (EOFError, KeyboardInterrupt):
        return None

    if raw.lower() == "q":
        return None
    if raw.lower() == "a":
        report_all(sessions)
        return None

    try:
        idx = int(raw) - 1
        if 0 <= idx < len(sessions):
            return sessions[idx]
    except ValueError:
        pass

    print(RED("Invalid selection."))
    return None


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------
def main() -> None:
    parser = argparse.ArgumentParser(description="Copilot Token Consumption Tracker")
    parser.add_argument("--all",     action="store_true",  help="Summarise all sessions")
    parser.add_argument("--session", metavar="ID",         help="Show a specific session by ID")
    parser.add_argument("--verbose", action="store_true",  default=True)
    args = parser.parse_args()

    print(BOLD(f"\n  Copilot Token Tracker  {DIM('— ' + TOKEN_METHOD)}"))
    print(DIM(f"  Scanning: {WS_STORAGE}\n"))

    sessions = find_sessions()
    if not sessions:
        print(RED("  No sessions found. Make sure VS Code debug logging is enabled for Copilot."))
        print(DIM("  Enable via: Copilot settings → Advanced → Enable debug logging"))
        sys.exit(1)

    if args.all:
        report_all(sessions)
        return

    if args.session:
        match = [s for s in sessions if s["session_id"].startswith(args.session)]
        if not match:
            print(RED(f"  No session found matching '{args.session}'"))
            sys.exit(1)
        for s in match:
            report_session(s, verbose=args.verbose)
        return

    # Interactive
    selected = pick_session(sessions)
    if selected:
        report_session(selected, verbose=args.verbose)


if __name__ == "__main__":
    main()
