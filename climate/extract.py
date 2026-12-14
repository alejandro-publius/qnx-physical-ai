"""Decode only the pinned SHT31 capture. No driver, network or board access."""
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


capture_sha = '6ca96c7e96fa298feca4ef77c81ace65bf14de76e4288bf5cef16b6831e5ddbf'
def extract(path):
    data = path.open('rb').read(1024 * 1024)
    require(sha256(data).hexdigest() == capture_sha, 'Expected the original sigrok SHT31 session')
    with ZipFile(BytesIO(data)) as archive:
        meta = ConfigParser()
        meta.read_string(archive.read('metadata').decode())
        dev = meta['device 1']
        signals = {v.lower(): 1 << (int(k[5:]) - 1) for k, v in dev.items() if k.startswith('probe')}
        result = i2c(archive, signals, int(dev['unitsize']))
    require(result['openBits'] == 28, 'Expected an unfinished command after the last complete read')
    messages = result['messages']
    require(len(messages) == 23 and all(m['address']==0x45 and m['read']==(i%2==0)
                                        for i,m in enumerate(messages)), 'Unexpected transaction sequence')
    frames = [bytes(m['bytes']).hex() for m in messages if m['read']]
    require(len(frames)==12 and all(len(row)==12 for row in frames), 'Incomplete reading')
    return {'capture':capture_sha,'address':69,'openBits':28,'frames':frames}

if __name__ == '__main__':
    print(json.dumps(extract(Path(sys.argv[1])), indent=2))
