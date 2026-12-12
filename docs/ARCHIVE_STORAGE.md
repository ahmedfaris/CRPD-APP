# Letters archive: storage in cabinets

This follows section 2.4 of the Letters Archive System specification. Records are stored in
**cabinets**. The record's index fields (unit, type, number, dates, subject) are what users
search and browse by; the storage path does not depend on them.

## Cabinets

| Code | Cabinet | Records |
|---|---|---|
| C1 | خزانة الكتب الرسمية — Official Letters | Incoming, outgoing and memos (IN, OUT, MEMO) |
| C2 | خزانة المطالعات — Mutala'at | MUT |
| C3 | خزانة التقارير — Reports | RPT |
| C4 | خزانة الملفات الشخصية — Personal & Sensitive | Records marked *Personal / sensitive data*, any type |

- **C4 is restricted.** A record in it is treated as at least Confidential:
  - every view is logged, and refused if the log cannot be written;
  - display names leave out the subject;
  - its `record.json` is encrypted.
- **Adding cabinets.** Administrators add cabinets in *Archive → Administration → Cabinets*, with no code change. A cabinet code is also its folder name, so it cannot change.
- **Deactivating.** A cabinet can be deactivated unless it is the last active cabinet for a record type.
- **Moving a record.** Only an administrator can move a record to another cabinet, from the record screen. A reason is required, and the move is written to the audit log (`MoveCabinet`). The record keeps its GUID.

## Layout on disk

```
<LAS_ARCHIVE_ROOT>/
  C1/2026/3f1c…-…/original_v1.pdf   scan of the original
                  original_v2.pdf   searchable PDF/A made from it (v1 is kept)
                  att01_v1.pdf      first attachment
                  att02_v1.xlsx
                  record.json       copy of the index fields
  drafts/9d2c…-…/                   outgoing letters and mutala'at before approval
```

The storage rules (FN-1 to FN-8):

- **FN-1:** each record's folder name is its GUID. It never changes.
- **FN-2:** the year in the path is the year the record was archived, set by the server.
- **FN-3:** file names are `original` or `att01` to `att99`, followed by `_vN`.
- **FN-4:** files are never overwritten or deleted.
  - A change is stored as a new version.
  - Removing a file in the application only hides it.
  - Each file's SHA-256 is checked whenever it is opened, and by a weekly job (*Administration → Stored file integrity*, or *Check now*).
- **FN-5:** `record.json` is rewritten whenever the record changes.
  - It holds the number, ISO dates, cabinet, unit codes (directorate, department, division at archiving time), subject, external party, confidentiality, archived by/at, and the list of files with their checksums.
  - It lets the archive be re-indexed if the database is lost.
  - For C4 and Confidential records it is encrypted with AES-256-GCM.
- **FN-6:** a draft is stored in `drafts/<GUID>/`. Its folder moves to the cabinet when it is approved and numbered.

## Display names

Users never see stored names. Downloads and exports use the display name, in this form:

`[number with / → -]_[record date]_[subject, max 50 characters]_[attNN]_[vN].ext`

For example: `IN-D1-02-2026-0312_2026-12-08_شكوى مواطن_att01.pdf`.

- These characters are removed: `\ / : * ? " < > |`.
- Confidential, Sensitive and C4 records show the number and date only, without the subject (FN-11).
- **ZIP export (FN-12).** *Download files (ZIP)* in the archive search exports the files of the records found, up to 200 records. The ZIP contains an `index.csv` sheet that opens in Excel. Each record in it is permission-checked and logged (`Export`).

## The encryption key

`record.json` encryption uses `LAS_STORAGE_KEY` (64 hex characters, e.g. `openssl rand -hex 32`).

If `LAS_STORAGE_KEY` is not set, a key is generated once in `LAS_KEY_FILE`:
- by default `./data/las-storage.key`;
- in Docker, `/data/keys/las-storage.key` on the `las_keys` volume.

**Back up the key separately from the archive.** Without it, the encrypted `record.json` files can't be read. Everything else in the archive stays readable without the key.

## Moving from the old folder structure

Earlier versions stored files under `unit/year/type/direction/month/number/`. On first start, the new version moves every record into its cabinet. For each file it:

1. copies the file to its new name;
2. checks the checksum of the copy;
3. updates the database;
4. removes the old file.

Empty old folders are then removed. A folder that still holds anything is left in place. The result is written to the log ("Archive storage moved to cabinets: …"). If the move is interrupted, it continues at the next start.

## Not in this version

These parts of the specification will come in a later phase:
- the rights-rules engine per cabinet;
- administrator-defined index fields;
- saved views;
- the incomplete-indexing tray and its monthly report;
- the UnitMapping table (old unit codes to new ones).

The search screen already groups results by directorate / department / division, year and type, using the stored unit codes.
