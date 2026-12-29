"""The server at Cloudflare, as a Python Worker. What it says stands in open_house; here is only what is Cloudflare's: how a question comes in, and the brake. It writes no logs."""

from urllib.parse import urlsplit

from js import Object
from pyodide.ffi import to_js
from workers import Response, WorkerEntrypoint

from open_house import web


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        at = urlsplit(request.url.partition("?")[0])        # Python remembers what it took apart, so what stands behind the question mark is cut off before
        if request.method == "POST" and not await self.room():
            status, back, said = web.busy()
        else:
            headers = {str(k).lower(): str(v) for k, v in request.headers.items()}
            body = await self.read(request) if request.method == "POST" else b""
            proofs = {name: str(getattr(self.env, name, None) or "") for name in web.PROOFS.values()}
            status, back, said = web.answer(request.method, at.path, f"{at.scheme}://{at.netloc}", headers, body, proofs)
        return Response(said.decode() if said else None, status=status, headers=back)

    async def room(self):
        """Whether one more message may come in this minute, at this one of Cloudflare's places. There is one count for everybody, so that nobody is told from anybody else."""
        return (await self.env.PACE.limit(to_js({"key": "everybody"}, dict_converter=Object.fromEntries))).success

    async def read(self, request):
        """The message, and of one that is too long only as much as shows it."""
        body, coming = b"", request.js_object.body and request.js_object.body.getReader()
        while coming and len(body) <= web.LONGEST:
            piece = await coming.read()
            if piece.done:
                return body
            body += piece.value.to_bytes()
        if coming:
            await coming.cancel()
        return body
