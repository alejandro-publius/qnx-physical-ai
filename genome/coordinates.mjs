// UCSC hg38 chromosome lengths, in display order. See REFERENCE.md for provenance.
export const CHROMOSOMES = Object.freeze([
  { name: 'chr1', length: 248956422 },
  { name: 'chr2', length: 242193529 },
  { name: 'chr3', length: 198295559 },
  { name: 'chr4', length: 190214555 },
  { name: 'chr5', length: 181538259 },
  { name: 'chr6', length: 170805979 },
  { name: 'chr7', length: 159345973 },
  { name: 'chr8', length: 145138636 },
  { name: 'chr9', length: 138394717 },
  { name: 'chr10', length: 133797422 },
  { name: 'chr11', length: 135086622 },
  { name: 'chr12', length: 133275309 },
  { name: 'chr13', length: 114364328 },
  { name: 'chr14', length: 107043718 },
  { name: 'chr15', length: 101991189 },
  { name: 'chr16', length: 90338345 },
  { name: 'chr17', length: 83257441 },
  { name: 'chr18', length: 80373285 },
  { name: 'chr19', length: 58617616 },
  { name: 'chr20', length: 64444167 },
  { name: 'chr21', length: 46709983 },
  { name: 'chr22', length: 50818468 },
  { name: 'chrX', length: 156040895 },
  { name: 'chrY', length: 57227415 },
].map(Object.freeze));

const PER_CHROM = 16;
const COUNT = CHROMOSOMES.length * PER_CHROM;
const TRACK = 'track type=bedGraph name="QNX synthetic" description="Synthetic QNX Hub tile values on hg38"';

export function interval(id) {
  if (!Number.isInteger(id) || id < 0 || id >= COUNT) {
    throw new RangeError(`Tile id must be an integer from 0 to ${COUNT - 1}.`);
  }
  const { name, length } = CHROMOSOMES[Math.floor(id / PER_CHROM)];
  const index = id % PER_CHROM;
  // Derive both boundaries from the full length to avoid cumulative rounding.
  const start = Math.floor(index * length / PER_CHROM);
  const end = Math.floor((index + 1) * length / PER_CHROM);
  return { chrom: name, start, end };
}

export function bedGraph(tiles) {
  if (!Array.isArray(tiles) || tiles.length !== COUNT) {
    throw new TypeError(`Expected exactly ${COUNT} tiles, including missing values.`);
  }
  const rows = new Array(COUNT);
  for (const tile of tiles) {
    if (!tile || typeof tile !== 'object' || Array.isArray(tile)) throw new TypeError('Expected a tile object.');
    const { id, value } = tile;
    const { chrom, start, end } = interval(id);
    if (rows[id] !== undefined) throw new Error(`Duplicate tile id ${id}.`);
    if (value !== null && (!Number.isSafeInteger(value) || value < 0)) {
      throw new TypeError(`Tile ${id} value must be a nonnegative safe integer or null.`);
    }
    // Index by ID so packet arrival order never changes coordinate order.
    rows[id] = value === null ? '' : `${chrom}\t${start}\t${end}\t${value}\n`;
  }
  return TRACK + '\n' + rows.join('');
}
