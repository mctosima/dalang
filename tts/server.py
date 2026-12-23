"""Speech for the two AI players: POST /tts {"text", "voice"} returns an MP3.

A thin wrapper around the edge-tts library with Microsoft's Indonesian voices: "andi" is Ardi,
"gadis" is Gadis. The service behind it
often stalls or closes a connection before any audio arrives, so several attempts overlap and the
first complete answer wins. Reachable only from the game server.
"""

import asyncio
import os

import edge_tts
from aiohttp import web

VOICES = {"andi": ("id-ID-ArdiNeural", "+8%"), "gadis": ("id-ID-GadisNeural", "+6%")}
ATTEMPTS = 6
STAGGER = 1.2  # seconds between later attempts; the first two start together
busy = asyncio.Semaphore(6)


async def attempt(text: str, voice: str) -> bytes:
    audio = bytearray()
    name, rate = VOICES[voice]
    speech = edge_tts.Communicate(text, name, rate=rate)
    async for chunk in speech.stream():
        if chunk["type"] == "audio":
            audio += chunk["data"]
    if len(audio) < 1000:
        raise RuntimeError("no audio")
    return bytes(audio)


async def synthesize(text: str, voice: str) -> bytes:
    running: set[asyncio.Task] = set()
    started = 0
    try:
        while started < ATTEMPTS or running:
            for _ in range(min(ATTEMPTS - started, 2 if started == 0 else 1)):
                running.add(asyncio.create_task(attempt(text, voice)))
                started += 1
            done, running = await asyncio.wait(
                running, timeout=STAGGER if started < ATTEMPTS else None, return_when=asyncio.FIRST_COMPLETED
            )
            for task in done:
                if task.exception() is None:
                    return task.result()
        raise RuntimeError("every attempt failed")
    finally:
        for task in running:
            task.cancel()


async def tts(request: web.Request) -> web.Response:
    body = await request.json()
    text = str(body.get("text", "")).strip()[:300]
    voice = body.get("voice")
    if not text or voice not in VOICES:
        raise web.HTTPBadRequest()
    async with busy:
        try:
            audio = await asyncio.wait_for(synthesize(text, voice), 12)
        except (TimeoutError, RuntimeError) as err:
            raise web.HTTPBadGateway(text=str(err) or "timeout") from err
    return web.Response(body=audio, content_type="audio/mpeg")


async def health(_: web.Request) -> web.Response:
    return web.json_response({"ok": True, "voices": list(VOICES)})


app = web.Application(client_max_size=16 * 1024)
app.add_routes([web.post("/tts", tts), web.get("/health", health)])

if __name__ == "__main__":
    web.run_app(app, host=os.environ.get("HOST", "0.0.0.0"), port=int(os.environ.get("PORT", "8080")), print=None)
