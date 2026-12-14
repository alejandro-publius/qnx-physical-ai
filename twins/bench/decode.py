"""Decode only the seven pinned sigrok files. No driver, network or board access."""
from configparser import ConfigParser
from hashlib import sha256
from io import BytesIO
from itertools import groupby
import json
from pathlib import Path
import sys
from zipfile import ZipFile


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def transitions(archive, mask, stride):
    # All named signals in these captures are in the low byte of a sample.
    require(0 < mask <= 255 and stride in (1, 2), "Unexpected channel layout")
    table = bytes(i & mask for i in range(256))
    last = None
    channels = [k for k in archive.namelist() if k.startswith("logic-1-")]
    for key in sorted(channels, key=lambda name: int(name.split("-")[-1])):
        data = archive.read(key)
        require(len(data) % stride == 0, "Incomplete sample")
        for x, _ in groupby(data[::stride].translate(table)):
            if last is not None and x != last:
                yield last, x
            last = x


def transaction(bits):
    # The setup for STOP or repeated START can add one rising clock edge.
    require(len(bits) >= 9 and len(bits) % 9 in (0, 1), "Partial I2C transaction")
    octets, acks = [], []
    for off in range(0, len(bits) - 8, 9):
        octets.append(sum(bits[off + k] << (7 - k) for k in range(8)))
        acks.append(bits[off + 8])
    address = octets.pop(0)
    read = bool(address & 1)
    require(acks == [0] * len(octets) + [int(read)], "Unexpected ACK pattern")
    return {"address": address >> 1, "read": read, "bytes": octets}


def i2c(archive, pin, stride):
    scl, sda = pin["scl"], pin["sda"]
    messages = []
    bits = None
    for a, b in transitions(archive, scl | sda, stride):
        if a & b & scl and (a ^ b) & sda:
            if bits is not None:
                messages.append(transaction(bits))
            bits = None if b & sda else []
        elif bits is not None and not (a & scl) and b & scl:
            bits.append(int(bool(b & sda)))
    # The SHT31 file ends before STOP. Never count an unfinished write as a read.
    return {"messages": messages, "openBits": len(bits) if bits is not None else None}


def display(archive, pin, stride):
    enable, rs, rw = pin["e"], pin["rs"], pin.get("rw", 0)
    lines = [pin["d" + str(i)] for i in range(4, 8)]
    mask = enable | rs | sum(lines) | rw
    stream = []
    for a, b in transitions(archive, mask, stride):
        if a & enable and not (b & enable) and not (a & rw):
            data = sum(1 << k for k, m in enumerate(lines) if a & m)
            stream.append((bool(a & rs), data))
    groups = []
    for printable, chunk in groupby(stream, key=lambda t: t[0]):
        if printable:
            values = [v for _, v in chunk]
            require(len(values) % 2 == 0, "Unpaired text nibble")
            pairs = zip(values[::2], values[1::2])
            groups.append(bytes(16 * a + b for a, b in pairs).decode("ascii"))
    return {"text": groups}


def decode(folder):
    pins = json.loads(Path(__file__).with_name("pins.json").read_text())
    out = []
    for source, digest in pins.items():
        path = folder / Path(source).name
        with path.open("rb") as f:
            data = f.read(1024 * 1024)
        require(sha256(data).hexdigest() == digest and path.stat().st_size == len(data),
                "Capture hash mismatch: " + path.name)
        with ZipFile(BytesIO(data)) as archive:
            meta = ConfigParser()
            meta.read_string(archive.read("metadata").decode())
            dev = meta["device 1"]
            signals = {v.lower(): 1 << (int(k[5:]) - 1)
                       for k, v in dev.items() if k.startswith("probe")}
            read = i2c if "scl" in signals else display
            out.append({"name": path.name, **read(archive, signals, int(dev["unitsize"]))})
    return out


if __name__ == "__main__":
    print(json.dumps(decode(Path(sys.argv[1]))))
