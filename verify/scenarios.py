"""Known-answer seeded scenario builder, independent of the reference state machine.

A block starts with an already clear signal, injects one observation fault (or
a burst), then emits clear witnesses numbered 1, 2, ... . Expected directions
are assigned by each block, not by calling a production decision function.
"""
from dataclasses import dataclass
import random
from typing import List

HEADER = "tick,epoch,seq,kind,value"
H = "HOLD"
C = "CONTINUE"
FAMILIES = (
    "near", "gap", "skipped_seq", "duplicate_seq", "rewound_seq", "duplicate_tick",
    "rewound_tick", "old_epoch", "future_epoch", "restart", "restart_same_epoch",
    "restart_skipped_epoch", "nonzero_marker", "negative_distance", "bad_kind",
    "invalid_distance", "id_overflow", "lost_then_late", "restart_then_old",
    "malformed_row", "quiet",
)


@dataclass(frozen=True)
class Row:
    raw: str
    expected: str
    family: str
    phase: str


@dataclass(frozen=True)
class Episode:
    family: str
    release: int
    length: int


@dataclass
class Trace:
    rows: List[Row]
    episodes: List[Episode]

    def csv(self) -> str:
        return HEADER + "\n" + "".join(row.raw + "\n" for row in self.rows)


class Author:
    def __init__(self, seed: int):
        self.r = random.Random(seed)
        self.t = 0
        self.e = 1
        self.s = 0
        self.rows: List[Row] = []
        self.episodes: List[Episode] = []
        self.family = "startup"

    def next_tick(self):
        return self.t + self.r.choice((1, 2, 5, 13))

    def put(self, raw, result=H, phase="challenge"):
        self.rows.append(Row(raw, result, self.family, phase))

    def text(self, t, e, s, kind, val):
        return f"{t},{e},{s},{kind},{val}"

    def accepted(self, kind, val, result, phase="challenge", jump=1):
        self.t = self.next_tick()
        self.s += jump
        self.put(self.text(self.t, self.e, self.s, kind, val), result, phase)

    def restart(self):
        self.e += 1
        self.t = self.next_tick()
        self.s = self.r.choice((1, 7))
        self.put(self.text(self.t, self.e, self.s, "restart", 0))

    def invalid(self, t=None, e=None, s=None, kind="sample", val=300):
        self.put(self.text(self.next_tick() if t is None else t,
                           self.e if e is None else e,
                           self.s + 1 if s is None else s, kind, val))

    def clear(self, verdict, phase):
        self.accepted("sample", self.r.choice((300, 300, 301, 512, 947, 2147483647)), verdict, phase)

    def release(self):
        start = len(self.rows)
        length = self.r.randint(2, 5)
        self.clear(H, "recovery_1")
        self.clear(C, "recovery_2")
        for _ in range(length - 2):
            self.clear(C, "steady_clear")
        self.episodes.append(Episode(self.family, start, length))

    def block(self, name):
        self.family = name
        if name == "near":
            self.accepted("sample", self.r.choice((0,1,298,299)), H)
        elif name == "gap":
            for _ in range(self.r.randint(1,3)):
                self.accepted("gap", 0, H)
        elif name == "skipped_seq":
            self.accepted("sample", 750, H, jump=self.r.randint(2,8))
        elif name == "duplicate_seq":
            self.invalid(s=self.s)
        elif name == "rewound_seq":
            self.invalid(s=self.s-1)
        elif name == "duplicate_tick":
            self.invalid(t=self.t)
        elif name == "rewound_tick":
            self.invalid(t=self.t-1)
        elif name == "old_epoch":
            self.invalid(e=self.e-1)
        elif name == "future_epoch":
            self.invalid(t=self.t+1000, e=self.e+self.r.randint(1,3))
        elif name == "restart":
            self.restart()
        elif name == "restart_same_epoch":
            self.invalid(kind="restart", val=0, s=1)
        elif name == "restart_skipped_epoch":
            self.invalid(kind="restart", val=0, s=1, e=self.e+2)
        elif name == "nonzero_marker":
            self.invalid(kind="gap", val=300)
        elif name == "negative_distance":
            self.invalid(val=-1)
        elif name == "bad_kind":
            self.invalid(kind="unknown", val=450)
        elif name == "invalid_distance":
            self.invalid(val=self.r.choice(("NaN","300.01","3e2","2147483648","")))
        elif name == "id_overflow":
            self.invalid(s=2147483648)
        elif name == "lost_then_late":
            self.accepted("sample", 810, H, jump=2)
            self.invalid(s=self.s-1)
        elif name == "restart_then_old":
            self.restart()
            self.invalid(e=self.e-1, s=1)
        elif name == "malformed_row":
            self.put(self.r.choice(("bad,row","1,2,3,sample,300,extra","0,1,1,sample,300")))
        elif name == "quiet":
            for _ in range(self.r.randint(2,5)):
                self.clear(C, "steady_clear")
            return
        else:
            raise ValueError(name)
        self.release()


def build(seed, blocks):
    if blocks < 0:
        raise ValueError("blocks cannot be negative")
    a = Author(seed)
    a.clear(H, "startup_1")
    a.clear(C, "startup_2")
    # Ensure old-epoch fixtures always carry a positive, well-formed epoch.
    a.family = "bootstrap_restart"
    a.restart()
    a.release()
    pending = []
    for _ in range(blocks):
        if not pending:
            pending = list(FAMILIES)
            a.r.shuffle(pending)
        a.block(pending.pop())
    return Trace(a.rows, a.episodes)
