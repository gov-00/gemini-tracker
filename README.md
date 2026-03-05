# Gemini Tracker

Track Gemini API usage (RPM, RPD, rate limits) in any Python project. Includes a chat demo app.

## Installation

1. **Python 3.9+** required.

2. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```

3. **Set your API key** (get one at [Google AI Studio](https://aistudio.google.com/)):
   ```bash
   # Option A: Copy .env.example to .env and edit
   cp .env.example .env

   # Option B: Environment variable
   # Windows (PowerShell)
   $env:GEMINI_API_KEY = "your-api-key"

   # Windows (cmd)
   set GEMINI_API_KEY=your-api-key

   # macOS / Linux
   export GEMINI_API_KEY=your-api-key
   ```

4. **Optional – model selection**: Set `GEMINI_MODEL` in `.env` to override the default `gemini-2.5-flash`. See `.env.example` for free-tier models (e.g. `gemini-2.0-flash`, `gemini-1.5-flash`, `gemini-1.5-pro`).

## Folder structure

```
gemini-tracker/
├── gemini_tracker_core.py   # Reusable tracker module (Python, stdlib only)
├── gemini_tracker_core.js   # Reusable tracker module (Node.js, no deps)
├── gemini_tracker.py        # Example Python chat app
├── example.js               # Example Node.js usage
├── requirements.txt         # Python deps (chat app)
├── package.json             # Node deps (example.js uses dotenv)
├── .env.example             # Template: GEMINI_API_KEY, GEMINI_MODEL
├── .env                     # Your keys (create from .env.example, not committed)
└── README.md
```

## Using the core tracker in your own project

You can copy either core module into your project:

- **Python**: `gemini_tracker_core.py` (stdlib only)
- **Node.js**: `gemini_tracker_core.js` (no deps)

### Python

Copy `gemini_tracker_core.py` into your project and import it. The core module has **no external dependencies** beyond the standard library.

```python
from gemini_tracker_core import UsageTracker, parse_retry_after, explain_rate_limit

# Create tracker (optionally set model name for display)
tracker = UsageTracker(model_name="gemini-2.5-flash")

# Before each API call
tracker.record_attempt()

try:
    response = client.models.generate_content(model="gemini-2.5-flash", contents="Hello")
    tracker.record_success()
    print(response.text)
except Exception as e:
    if "429" in str(e) or "RESOURCE_EXHAUSTED" in str(e):
        retry = parse_retry_after(e)
        tracker.record_rate_limit(explain_rate_limit(e), retry_after=retry)
        print("Rate limited, wait", retry, "seconds")

# Show stats
print(tracker.format_stats())
```

### JavaScript (Node.js)

Copy `gemini_tracker_core.js` into your project and import it.

```js
const { UsageTracker, parseRetryAfter, explainRateLimit } = require('./gemini_tracker_core');

const tracker = new UsageTracker({ modelName: 'gemini-2.5-flash' });

tracker.recordAttempt();
try {
  // Replace with your real Gemini call
  // const response = await client.models.generateContent({ model: 'gemini-2.5-flash', contents: 'Hello' });
  tracker.recordSuccess();
} catch (e) {
  if (String(e).includes('429') || String(e).includes('RESOURCE_EXHAUSTED')) {
    const retry = parseRetryAfter(e);
    tracker.recordRateLimit(explainRateLimit(e), retry);
  }
}

console.log(tracker.formatStats({ ascii: true })); // ascii avoids Windows encoding issues
```

### API

- **`UsageTracker(model_name=None)`** – Tracks calls, rate limits, countdown
- **`record_attempt()`** – Call before each API request (success or failure)
- **`record_success()`** – Call after a successful response
- **`record_rate_limit(msg, retry_after)`** – Call when you get a 429
- **`format_stats(width=70)`** – Returns formatted stats box as string
- **`calls_this_minute()`** / **`daily_calls()`** / **`seconds_until_reset()`** – Raw stats
- **`parse_retry_after(err)`** – Extract retry seconds from error
- **`explain_rate_limit(err)`** – User-friendly 429 explanation

## Run the example chat app

```bash
python gemini_tracker.py
```

Commands: `/quit`, `/stats`

## Run the Node.js example

```bash
npm install
node example.js
```

The example reads `GEMINI_MODEL` from `.env` if set (default: `gemini-2.5-flash`).

## Rate limits

- **RPM** – Requests per minute
- **RPD** – Requests per day (resets midnight Pacific)
- **TPM** – Tokens per minute
