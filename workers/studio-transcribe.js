const ALLOWED_ORIGIN = "https://scanzybwoy123.github.io";
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers }
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const headers = cors(origin);

    if (request.method === "OPTIONS") {
      if (origin !== ALLOWED_ORIGIN) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers });
    }

    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "ByteHarbor Studio transcription" }, 200, headers);
    }
    if (url.pathname !== "/transcribe" || request.method !== "POST") {
      return json({ error: "Not found" }, 404, headers);
    }
    if (origin !== ALLOWED_ORIGIN) {
      return json({ error: "This endpoint only accepts requests from ByteHarbor Studio." }, 403, headers);
    }

    const contentType = request.headers.get("Content-Type") || "";
    if (!contentType.startsWith("audio/")) {
      return json({ error: "Send an audio file using an audio MIME type." }, 415, headers);
    }

    const declaredSize = Number(request.headers.get("Content-Length") || 0);
    if (declaredSize > MAX_AUDIO_BYTES) {
      return json({ error: "Audio is too large. The current limit is 15 MB." }, 413, headers);
    }

    try {
      const audioBuffer = await request.arrayBuffer();
      if (!audioBuffer.byteLength) return json({ error: "No audio was received." }, 400, headers);
      if (audioBuffer.byteLength > MAX_AUDIO_BYTES) {
        return json({ error: "Audio is too large. The current limit is 15 MB." }, 413, headers);
      }

      const bytes = new Uint8Array(audioBuffer);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const audioBase64 = btoa(binary);

      const result = await env.AI.run("@cf/openai/whisper-large-v3-turbo", {
        audio: audioBase64,
        task: "transcribe",
        vad_filter: true
      });

      return json({
        text: result.text || "",
        vtt: result.vtt || "",
        segments: result.segments || [],
        word_count: result.word_count || 0,
        model: "@cf/openai/whisper-large-v3-turbo"
      }, 200, headers);
    } catch (error) {
      return json({ error: "Transcription failed. Please try a shorter or clearer audio clip.", detail: String(error?.message || error).slice(0, 240) }, 502, headers);
    }
  }
};