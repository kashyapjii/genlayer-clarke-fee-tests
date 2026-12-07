# v0.4.0
# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }
"""
FeeProbe - a deliberately boring contract whose only job is to exercise the
distinct fee categories of GenLayer's Phase 3 (Clarke) fee policy.

GenVM v0.4 executor line (the one Clarke and Bradbury Phase 3 route to):
header "# v0.4.0" + the kzybg... py-genlayer runner, `import genlayer as gl`,
`gl.contract.Contract`.

  set_small(s)   tiny storage write           -> receipt + small storage
  set_blob(n)    n-byte storage write          -> storage scales with n
  fail()         raises UserError              -> FINISHED_WITH_ERROR, fees still consumed
  llm_word()     one LLM call (strict_eq)      -> nondeterministic consensus work
  web_len(url)   one web fetch (strict_eq)     -> nondeterministic consensus work
  ping(addr)     emits an internal message     -> message fee budget is consumed
  on_ping()      message target                -> child transaction
"""
import genlayer as gl
from genlayer.types import *


class FeeProbe(gl.contract.Contract):
    note: str
    blob: str
    word: str
    page_len: u256
    pings: u256

    def __init__(self, note: str):
        self.note = note[:64]

    @gl.public.view
    def get_state(self) -> dict:
        return {
            "note": self.note,
            "blob_len": len(self.blob),
            "word": self.word,
            "page_len": int(self.page_len),
            "pings": int(self.pings),
        }

    @gl.public.write
    def set_small(self, note: str) -> None:
        self.note = note[:64]

    @gl.public.write
    def set_blob(self, n: int) -> None:
        if n < 0 or n > 20000:
            raise gl.vm.UserError("n out of range")
        self.blob = "x" * n

    @gl.public.write
    def fail(self) -> None:
        raise gl.vm.UserError("intentional failure for fee testing")

    @gl.public.write
    def llm_word(self) -> None:
        def run() -> str:
            out = gl.nondet.exec_prompt(
                "Reply with exactly one lowercase word and nothing else: "
                "the colour of a clear daytime sky."
            )
            return out.strip().lower().strip(".")[:16]

        self.word = gl.eq_principle.strict_eq(run)

    @gl.public.write
    def web_len(self, url: str) -> None:
        def run() -> int:
            body = gl.nondet.web.render(url, mode="text") or ""
            # bucket the length so tiny rendering differences still agree
            return (len(body) // 1000) * 1000

        self.page_len = u256(gl.eq_principle.strict_eq(run))

    @gl.public.write
    def ping(self, target: str) -> None:
        gl.contract.get_at(Address(target)).emit(on="accepted").on_ping()

    @gl.public.write
    def on_ping(self) -> None:
        self.pings = self.pings + u256(1)
