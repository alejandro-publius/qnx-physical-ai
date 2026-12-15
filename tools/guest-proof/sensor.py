"""Verify two recorded SHT3x guests offline using only the Python standard library."""
import argparse
from collections import Counter
from hashlib import sha256
import itertools
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import zlib

CLIMATE = Path(__file__).resolve().parents[2] / 'climate'
CLIENTS = ('original', 'pr4', 'bounded')
CASES, WIDTH = 29753, 56
# Pin the complete gzip streams, including headers and trailers.
BOOTS = (
    ('verified', '1b9358ed58240c46085fa2586bf7c5bb7eb99e87ca0cb681666fb010da9c2e05'),
    ('verified/repeat', '8c70cc373adc40a0fd1ce953ab275f160c5f7db580deb4472f20104b9e6293c7'),
)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(data):
    return sha256(data).hexdigest()


def read(path, limit, pin=None):
    require(path.is_file() and 0 < path.stat().st_size <= limit, 'Missing or oversized input.')
    with path.open('rb') as stream:
        data = stream.read(limit + 1)
    require(len(data) <= limit, 'Oversized input.')
    if pin:
        require(digest(data) == pin, 'Input checksum mismatch.')
    return data


def frames_from_capture(path):
    saved = read(CLIMATE / 'frames.json', 4096,
                 '844e2182c7c9870e31d190b3705b797d5925b95e7a214736bb0a384c41932b52')
    info = json.loads(saved)
    if path:
        read(path, 1024 * 1024, info['capture'])
        # The optional extraction is the sole use of another Hub program.
        result = subprocess.run([sys.executable, '-I', '-B', str(CLIMATE / 'extract.py'), str(path)],
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30)
        require(result.returncode == 0 and result.stdout == saved, 'Capture extraction differs.')
    return [bytes.fromhex(f) for f in info['frames']]


def unpack(blob):
    """Decode literals, escaped high bytes and overlapping distance/length copies."""
    out = bytearray()
    pos = 0
    while pos < len(blob):
        tag = blob[pos]
        pos += 1
        if tag < 128:
            out.append(tag)
        elif tag == 255:
            require(pos < len(blob) and blob[pos] >= 128, 'Invalid literal.')
            out.append(blob[pos])
            pos += 1
        else:
            require(pos + 2 <= len(blob), 'Missing copy distance.')
            distance = int.from_bytes(blob[pos:pos + 2], 'little')
            pos += 2
            require(0 < distance <= len(out), 'Invalid copy distance.')
            for _ in range(tag - 124):
                out.append(out[-distance])
        require(len(out) <= CASES * WIDTH, 'Extra output bytes.')
    require(len(out) == CASES * WIDTH, 'Incomplete output.')
    return bytes(out)


def decode(folder, pin):
    compressed = read(CLIMATE / folder / 'qnx-serial.txt.gz', 128 * 1024, pin)
    decoder = zlib.decompressobj(31)  # gzip with CRC validation
    serial = decoder.decompress(compressed, 1024 * 1024)
    require(decoder.eof and not decoder.unused_data, 'Incomplete, oversized or trailing gzip data.')
    lines = iter(serial.decode('ascii').splitlines())
    start, token, plan = next(lines).split()
    require(start == 'HUB-START' and [next(lines) for _ in range(4)] == [
        'QNX 8.0.0 x86_64', 'KERNEL 2026/10/30-09:10:05EDT',
        'COMPILER qcc -Vgcc_ntox86_64 GCC 12.2.0', 'GUEST cpus=2 parent=10'
    ], 'Unexpected guest environment.')
    outputs = {}
    for name in CLIENTS:
        require(next(lines) == 'CLIENT ' + name and next(lines) == f'ROWS {CASES} {CASES * WIDTH}',
                'Unexpected client or length.')
        chunks = []
        for line in lines:
            if line == 'END-ROWS':
                break
            require(re.fullmatch('(?:[0-9a-f]{2}){1,64}', line), 'Invalid serial payload.')
            chunks.append(line)
        outputs[name] = unpack(bytes.fromhex(''.join(chunks)))
    require(list(lines) == ['HUB-END ' + token], 'Unexpected end marker.')
    return outputs, {'id': token, 'plan': plan, 'serial_sha256': digest(serial)}


def crc(word):
    value = 0xff
    for byte in word:
        value ^= byte
        for _ in range(8):
            value = ((value << 1) & 255) ^ (0x31 if value & 128 else 0)
    return value


def valid(frame):
    return crc(frame[:2]) == frame[2] and crc(frame[3:5]) == frame[5]


def schedule(frames):
    for frame in frames:
        yield 'clean', frame, [(0, frame)], 0
        for first in range(48):
            for second in itertools.chain([None], range(first + 1, 48)):
                mask = 1 << first
                if second is not None:
                    mask |= 1 << second
                changed = (int.from_bytes(frame, 'little') ^ mask).to_bytes(6, 'little')
                require(not valid(changed), 'Unexpected valid mutation.')
                yield 'one' if second is None else 'two', frame, [(0, changed)], 0
    for pattern in itertools.product('.THWR', repeat=6):
        seq = []
        for event, frame in zip(pattern, frames):
            payload = bytearray(frame)
            if event in 'TH':
                payload[0 if event == 'T' else 3] ^= 1
            seq.append(({'W': 1, 'R': 2}.get(event, 0), bytes(payload)))
        yield 'sequence', ''.join(pattern), seq, 0
    for flag in (1, 2, 4):
        yield 'control', None, [(0, f) for f in frames[:6]], flag
    yield 'stale', None, [(0, f) for f in frames[:5] + frames[:1]], 0


def values(frame):
    temp, humidity = struct.unpack('>HxHx', frame)
    # Preserve the C sample's single-precision division before subtracting 45.
    scaled = struct.unpack('<f', struct.pack('<f', 175 * temp / 65535))[0]
    return struct.pack('<ff', scaled - 45, 100 * humidity / 65535)


def expected(name, seq, flag):
    bounded = name == 'bounded'
    if flag in (1, 2):  # failing initialization command
        return bytes([1 if bounded else 255, 0, 0, int(bounded), 0, 0, flag]).ljust(WIDTH, b'\0')
    attempts = reads = mask = streak = 0
    output = bytearray(48)
    for index, (event, frame) in enumerate(seq):
        attempts += 1
        reads += event != 1
        if event == 0 and (name == 'original' or valid(frame)):
            mask |= 1 << index
            streak = 0
            output[index * 8:index * 8 + 8] = values(frame)
        else:
            streak += 1
            if bounded and streak == 3:
                return bytes([1, attempts, reads, 1, mask, 0, 2, 0]) + output
    # A normal simulated end of the six-attempt window differs from an early stop.
    return bytes([int(bounded and flag == 4), attempts, reads, 1, mask, 1, 2, 0]) + output


def verify(capture):
    frames = frames_from_capture(capture)
    require(len(frames) == 12 and all(map(valid, frames)), 'Invalid clean frames.')
    receipt = json.loads(read(CLIMATE / 'verified/qnx.json', 4096,
                              'b0d30101cb13ec4613140593152e29f8f8b2f5f35f488ffc8241dfbcd9ff4259'))
    outputs, first = decode(*BOOTS[0])
    repeat, second = decode(*BOOTS[1])
    require(first['id'] != second['id'] and first['plan'] == second['plan'] and outputs == repeat,
            'Different plans or outputs, or duplicate boot ID.')
    stats = {name: Counter() for name in CLIENTS}
    groups = Counter()
    inputs = sha256()
    for i, (group, ref, seq, flag) in enumerate(schedule(frames)):
        groups[group] += 1
        packed = bytes([len(seq), flag]) + b''.join(bytes([event]) + f for event, f in seq)
        inputs.update(packed.ljust(44, b'\0'))
        for name, data in outputs.items():
            row = data[i * WIDTH:(i + 1) * WIDTH]
            require(row == expected(name, seq, flag), f'{name} differs at case {i + 1}.')
            code, attempts, _, cleanup, mask, ended = row[:6]
            counts = stats[name]
            if group in ('clean', 'one', 'two'):
                counts[group + '_accepted'] += bool(mask)
                if group != 'clean':
                    counts['changed_values_accepted'] += bool(mask and row[8:16] != values(ref))
                    counts['checksum_only_accepted'] += bool(mask and row[8:16] == values(ref))
            elif group == 'sequence':
                fault = re.search('[THWR]{3}', ref)
                if fault:
                    counts['stopped_at_third'] += int(code == cleanup == 1 and not ended and attempts == fault.end())
                    counts['normal_end_despite_streak'] += int(not code and ended)
                else:
                    counts['other_sequences_completed'] += int(not code and ended and attempts == 6)
            elif group == 'stale':
                counts['accepted_stale'] += int(mask == 63 and row[8:16] == row[48:56])
            else:
                counts[f'control_{flag}_exit'] = code
                counts[f'control_{flag}_cleanup'] = cleanup
    require(sum(groups.values()) == CASES and inputs.hexdigest() == receipt['inputs'], 'Input schedule differs.')
    for client in receipt['clients']:
        name = client['name']
        read(CLIMATE / (name + '.c'), 16384, client['source'])
        require(digest(outputs[name]) == client['digest'], 'Output hash differs.')
    return {'boots': [first, second], 'cases_per_client': CASES, 'outcomes_per_boot': CASES * len(CLIENTS),
            'outputs_sha256': {name: digest(data) for name, data in outputs.items()},
            'matched_bytes': sum(map(len, outputs.values())), 'inputs_sha256': inputs.hexdigest(),
            'capture_checked': bool(capture), 'groups': groups, 'clients': stats}


def summary(report):
    c = report['clients']
    original, bounded = c['original'], c['bounded']
    lines = [f"Two recorded QNX 8 x86_64 boots · simulated I²C · {report['outcomes_per_boot']:,} matching outcomes",
             'Accepted frames         Clean   One-bit   Two-bit   Stale']
    for label, name in zip(('QNX sample', 'PR #4 · CRC', 'Hub · bounded'), CLIENTS):
        s = c[name]
        lines.append(f"{label:<22} {s['clean_accepted']:>6,} {s['one_accepted']:>9,}"
                     f" {s['two_accepted']:>9,} {s['accepted_stale']:>7,}")
    lines += [f"The sample accepted {original['changed_values_accepted']:,} value changes and "
              f"{original['checksum_only_accepted']:,} checksum-only changes.",
              f"Only Hub stopped at the third consecutive fault in all {bounded['stopped_at_third']:,} "
              "qualifying sequences.",
              f"All three completed the other {bounded['other_sequences_completed']:,} sequences "
              "and accepted the valid stale replay.",
              'Offline consistency check. No hardware or operator authentication.']
    if report['capture_checked']:
        lines.append('All 12 payloads match the supplied sigrok capture.')
    return '\n'.join(lines)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--capture', type=Path, help='also extract and compare the pinned sigrok session')
    parser.add_argument('--json', action='store_true', help='print hashes and counts')
    args = parser.parse_args()
    try:
        report = verify(args.capture)
        print(json.dumps(report, indent=2) if args.json else summary(report))
    except (OSError, ValueError, StopIteration, zlib.error, subprocess.SubprocessError):
        parser.exit(2, 'Sensor verification failed. Check the capture and archived files.\n')
