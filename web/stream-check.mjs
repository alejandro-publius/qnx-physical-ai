// Captured from ports/zlib/probe.c on macOS with zlib 1.2.12.
// Z_SYNC_FLUSH separates the first two synthetic rows from the last row.
const split = 19;
const wire = Uint8Array.of(
  0x78, 0x9c, 0x32, 0xd0, 0x31, 0x32, 0x34, 0xe0, 0x32, 0x04,
  0x92, 0x86, 0x5c, 0x00, 0x00, 0x00, 0x00, 0xff, 0xff,
  0x33, 0x02, 0x92, 0x46, 0x5c, 0x00, 0x1c, 0xfb, 0x02, 0xf2,
);
const expected = "0,210\n1,211\n2,212\n";

// Also verify the Adler-32 trailer in case a decoder tolerates short input.
function checksumMatches(input, bytes) {
  if (input.length < 6) return false;
  let a = 1, b = 0;
  for (const byte of bytes) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return new DataView(input.buffer).getUint32(input.length - 4) === b * 65536 + a;
}

export async function checkStream(mode, cut = split) {
  if (!["valid", "truncated", "corrupt_tail"].includes(mode))
    throw new TypeError("Choose a known batch.");
  if (mode === "truncated" && (!Number.isInteger(cut) || cut < 1 || cut >= wire.length))
    throw new RangeError("Cut the batch after 1 to 28 bytes.");

  const input = wire.slice(0, mode === "truncated" ? cut : wire.length);
  if (mode === "corrupt_tail") input[input.length - 1] ^= 1;
  const decoder = new DecompressionStream("deflate");
  const reader = decoder.readable.getReader();
  const writer = decoder.writable.getWriter();
  const staged = [];

  // Read concurrently so backpressure cannot block a write. Either end can
  // reject, and different decoders may expose different amounts before then.
  async function receive() {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      staged.push(...value);
    }
  }
  async function send() {
    await writer.write(input.subarray(0, split));
    if (input.length > split) await writer.write(input.subarray(split));
    await writer.close();
  }
  const outcomes = await Promise.allSettled([receive(), send()]);
  const finished = outcomes.every(outcome => outcome.status === "fulfilled");
  const accepted = finished && checksumMatches(input, staged) &&
    staged.length === expected.length && staged.every((byte, i) => byte === expected.charCodeAt(i));
  const delivered = accepted ? String.fromCharCode(...staged) : "";
  return { inputBytes: input.length, stagedBytes: staged.length, finished,
    accepted, deliveredBytes: delivered.length, delivered };
}

export function mountStreamCheck(root) {
  const fallback = () => {
    root.textContent = "This demo needs a browser with deflate decompression. You can still run the C test kit.";
  };
  if (typeof globalThis.DecompressionStream !== "function") return fallback();

  root.innerHTML = [
    '<div class="stream-check">',
    '<h3>Try a compressed batch</h3>',
    '<p>Send three synthetic readings through your browser. Release the batch only after the stream ends and the checksum and all three rows match.</p>',
    '<div class="stream-controls" role="group" aria-label="Batch condition">',
    '<button type="button" class="stream-case" data-case="truncated">Truncated</button>',
    '<button type="button" class="stream-case" data-case="corrupt_tail">Bad checksum</button>',
    '<button type="button" class="stream-case" data-case="valid">Complete</button>',
    '</div>',
    '<label class="stream-cut"><span>Cut after <strong class="stream-offset"></strong> of 29 compressed bytes</span>',
    '<input type="range" min="1" max="28" value="19"></label>',
    '<div class="stream-result" role="status" aria-live="polite" aria-atomic="true">',
    '<strong class="stream-verdict"></strong><p class="stream-detail"></p></div>',
    '<p class="stream-note">Browser run only. The input comes from the macOS C probe. Buffering can vary by decoder. QNX requires a separate target run.</p>',
    '</div>',
  ].join("");
  const buttons = root.querySelectorAll(".stream-case");
  const cut = root.querySelector(".stream-cut");
  const slider = cut.querySelector("input");
  const result = root.querySelector(".stream-result");
  const verdict = root.querySelector(".stream-verdict");
  const detail = root.querySelector(".stream-detail");
  let revision = 0;

  async function run(mode) {
    const current = ++revision;
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.case === mode));
    cut.hidden = mode !== "truncated";
    cut.querySelector(".stream-offset").textContent = slider.value;
    result.dataset.state = "working";
    verdict.textContent = "Checking batch…";
    detail.textContent = "";
    try {
      const batch = await checkStream(mode, Number(slider.value));
      if (current !== revision) return;
      result.dataset.state = batch.accepted ? "accepted" : "withheld";
      verdict.textContent = batch.deliveredBytes + " bytes released";
      if (batch.accepted) {
        detail.textContent = "All three readings passed. The decoder finished and the checksum matched.";
      } else {
        const reason = mode === "truncated" ? "The stream ended early." :
          mode === "corrupt_tail" ? "One bit in the checksum changed." : "The complete batch failed validation.";
        const count = batch.stagedBytes;
        detail.textContent = reason + (count ?
          " Publishing early would expose " + count + (count === 1 ? " unchecked byte." : " unchecked bytes.") :
          " The decoder returned no data before validation failed.");
      }
    } catch {
      if (current === revision) fallback();
    }
  }
  for (const button of buttons) button.addEventListener("click", () => run(button.dataset.case));
  slider.addEventListener("input", () => run("truncated"));
  return run("truncated");
}
