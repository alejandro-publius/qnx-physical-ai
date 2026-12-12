# GRCh38 coordinates for synthetic tiles

The display uses chromosome names and lengths from the [UCSC hg38 chromosome sizes](https://hgdownload.soe.ucsc.edu/goldenPath/hg38/bigZips/hg38.chrom.sizes). It includes `chr1` through `chr22` in numeric order, then `chrX` and `chrY`. These 24 rows span 3,088,269,832 bases. All tile values are synthetic. The module stores no sequence or sample data.

For a chromosome of length `L`, tile `i` covers the zero-based interval from `floor(i × L / 16)` inclusive to `floor((i + 1) × L / 16)` exclusive. Each chromosome gets 16 tiles, so widths vary across chromosomes. IDs 0–15 cover `chr1` and 368–383 cover `chrY`.

The [UCSC bedGraph format](https://genome.ucsc.edu/goldenPath/help/bedgraph.html) uses a track header and four data columns. The exporter orders rows by chromosome and start, omits null values to preserve gaps, and writes explicit zeros. It excludes packet timing and status.

## Offline check

The coordinate test checks a SHA-256 digest of the 24 selected UCSC rows in display order. Each row contains the chromosome name, one tab, the decimal length and one LF. The digest of this subset is `1901777f65ef618569eabb62967c5ace55a63b4bef8795af7a8838fc7042858b`.
