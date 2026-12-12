# A 25 °C reading arrives as 30.469 °C

Open **Climate sensor** in the [Hardware lab](http://127.0.0.1:4173/#studio). The virtual sensor sends a temperature of 25 °C. Flipping one bit raises the reading by 5.469 °C. The [pinned C sample](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/temp-humidity-sht3x/c/src/temp-humidity-sht3x.c#L65-L99) accepts it because the read succeeded. It skips the two checksum bytes when converting the data.

Select **Clean frame** to restore 25 °C. Then select **Changed temperature, matching CRC**. The same warmer value now passes both checks. A checksum can flag damage in transit. It cannot tell whether the temperature was right at the source.

## Read the six bytes

Each measurement contains a high byte, a low byte and a CRC-8 checksum. The table shows hexadecimal bytes in wire order.

| Frame | Temperature | CRC | Humidity | CRC | Sample | Guard |
| --- | --- | --- | --- | --- | --- | --- |
| Clean | `66 66` | `93` | `80 00` | `A2` | 25.000 °C | Accept |
| Default flip | `6E 66` | `93` | `80 00` | `A2` | 30.469 °C | Reject |
| Warmer with matching CRC | `6E 66` | `A4` | `80 00` | `A2` | 30.469 °C | Accept |

In **Flip one bit**, choose a byte in the packet or the **Byte** menu. Then choose a bit. Numbers above the digits run from 7 to 0 within the byte. Each selection starts from the clean frame. Exported cases count from 0 to 47 in wire order, most significant bit first. The default is position 4, or bit 3 of the first byte.

The sample accepts all **48 single-bit flips** of this frame. Changing one of the 32 data bits alters one reading. Changing one of the 16 checksum bits leaves both numbers intact. The guard rejects all 48 damaged frames. Seven controls cover the clean packet, a warmer packet with matching CRC, Sensirion’s test word, conversion endpoints, two transport errors and a subsequent successful read.

## Reproduce the result

Set `samples` to the pinned checkout in the [Hardware lab guide](studio.md). From the Hub root run the following commands.

```sh
node scripts/studio.mjs record "$samples" climate
node --test tests/studio-climate.test.mjs tests/change-climate.test.mjs
node scripts/studio-changes.mjs "$samples"
```

The [recorder](../lab/studio/climate/record.c) calls `sht3x_init` once and `sht3x_read` twice per input. The first call uses the virtual I²C response directly. On the second call a guard in the test double returns an I/O error if either checksum fails. The sample’s own error path then returns an invalid reading.

The last command rebuilds the original and changed samples for all four devices in temporary directories. The [proposed climate patch](../lab/changes/climate.patch) checks the bytes inside `sht3x_read` before conversion. Even with the external guard off, the patched sample rejects all 48 damaged frames. The [comparison](../lib/change-climate.mjs) verifies that these are the only changed readings and that all seven controls still match.

The [recording](../web/studio-climate.json) stores temperature and relative humidity as pairs of integers in thousandths of °C and thousandths of a percentage point. A null reading means rejection. The extra decimal preserves tiny changes in the sample’s returned floats. It does not imply sensor precision.

The [browser validator](../web/studio-climate.mjs) reconstructs each frame independently. It uses polynomial division for the checksums and the conversion formulas in [Sensirion’s SHT3x-DIS datasheet, sections 4.12–4.13 and table 20](https://admin.sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf#page=14). Each word starts at `FF`, uses polynomial `31` with no reflection or final XOR, and must match its own CRC. Sensirion’s example gives `92` for `BE EF`.

The browser selects recorded host C results. The study covers one starting frame and all its single-bit changes. It cannot establish bus error rates, detect every possible multi-bit change or verify physical sensor behavior or QNX timing.
