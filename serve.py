#!/usr/bin/env python3
"""Serve the workbench with caching turned off, so a normal reload always picks up code changes.

Also answers POST /api/ask for the Ask panel, like api/ask.js does on Vercel: Pollinations' free text API (no key,
1 answer per 45 s), or Groq / Gemini if GROQ_API_KEY / GEMINI_API_KEY is set in the environment before starting."""
import http.server
import json
import os
import re
import sys
import urllib.error
import urllib.request

KEYED = [
    ('GROQ_API_KEY', 'https://api.groq.com/openai/v1/chat/completions', os.environ.get('GROQ_MODEL', 'llama-3.3-70b-versatile'), 'groq'),
    ('GEMINI_API_KEY', 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', os.environ.get('GEMINI_MODEL', 'gemini-2.5-flash'), 'gemini'),
]
FREE_URL, FREE_LIMIT = 'https://text.pollinations.ai/openai', 16000


class NoCache(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        super().end_headers()

    def _json(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path != '/api/ask':
            return self._json(404, {'error': 'not found'})
        try:
            body = json.loads(self.rfile.read(min(int(self.headers.get('Content-Length') or 0), 200000)) or b'{}')
            msgs = [{'role': m['role'], 'content': str(m['content'])[:20000]} for m in body.get('messages', [])[-12:]
                    if isinstance(m, dict) and m.get('role') in ('system', 'user', 'assistant')]
            if not msgs:
                return self._json(400, {'error': 'no messages'})
            prov = next((p for p in KEYED if os.environ.get(p[0])), None)
            if prov:
                url, via = prov[1], prov[3]
                payload = {'model': prov[2], 'messages': msgs, 'max_tokens': 700, 'temperature': 0.3}
                headers = {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + os.environ[prov[0]]}
            else:
                over = sum(len(m['content']) for m in msgs) - (FREE_LIMIT - 200)
                if over > 0 and msgs[0]['role'] == 'system':
                    msgs[0]['content'] = msgs[0]['content'][:max(2000, len(msgs[0]['content']) - over)]
                url, via, payload, headers = FREE_URL, 'free', {'model': 'openai', 'messages': msgs}, {'Content-Type': 'application/json'}
            req = urllib.request.Request(url, json.dumps(payload).encode(), headers)
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    d = json.load(r)
            except urllib.error.HTTPError as e:
                if e.code in (402, 429):  # free tier: "Retry after 33s"
                    m = re.search(r'(\d+)\s*s\b', e.read().decode('utf-8', 'replace'))
                    return self._json(429, {'error': 'busy', 'retryAfter': int(e.headers.get('Retry-After') or (m and m.group(1)) or 45)})
                return self._json(502, {'error': 'provider %d' % e.code})
            out = {'text': d['choices'][0]['message']['content'], 'via': via}
            if via == 'free':
                out['every'] = 45
            return self._json(200, out)
        except Exception as e:  # noqa: BLE001 - any failure: the page shows its offline answer
            return self._json(502, {'error': str(e)})


if __name__ == '__main__':
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
    print(f'Fire Guard Workbench on http://localhost:{port}')
    http.server.ThreadingHTTPServer(('127.0.0.1', port), NoCache).serve_forever()
