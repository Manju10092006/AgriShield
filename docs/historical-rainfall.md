# Historical rainfall simulation

This is a historical demo, not live rainfall monitoring, a drought forecast, or an insurance decision. The bundled dataset records rainfall at state level. Its state labels are repeated in the legacy district field; that does not make the readings district-level.

For daily data, incomplete state-years are excluded, including years with missing or conflicting readings. The historical comparison uses ten complete, consecutive preceding calendar years, not the current year's rainfall. Historical drought frequency only includes earlier years that could themselves be evaluated. When no prior evaluated year exists, the frequency defaults to zero for scoring; it does not establish that no drought previously occurred. A zero or unavailable baseline is not evaluated. The risk score is normalized across the evaluated historical sample, not calibrated as a probability.

Local payout records are simulation outputs only. They do not transfer funds and must not be used to make financial decisions.

## Local simulation record integrity (review only)

A genuinely absent simulation log starts empty. An unreadable, oversized, malformed or non-object-array JSON log does not: operator routes return generic unavailable (HTTP 503) without exposing file paths or contents. Both logs are checked before the monitor reads rainfall data, and again before local evaluation writes. Do not re-run the simulation to recover damaged records. Preserve the original bytes for an authorized review, and keep admin endpoints disabled for ordinary grower use.

Each local log is bounded to 8 MiB, read as strict JSON and updated under one process-wide reentrant lock. A same-directory restricted temporary file is flushed and fsynced before atomic replacement; the parent directory is fsynced on supported POSIX filesystems. Failures before replacement preserve the original file and attempt temporary cleanup. If directory sync fails after replacement, the durability outcome is uncertain and operator review is required: retrying could duplicate a simulation record. Restrict the filesystem and directory permissions; the implementation is not a hostile-directory or arbitrary external-writer security boundary.

This is single-process coordination, not cross-process/multi-replica locking, not a database, not a cross-file transaction and not proof of a configured backup. A failure between drought and payout simulation record updates can still leave a partial pair; no automatic retries or replay. Reconcile the two exact records privately under the operator recovery procedure before any further simulation. These records never transfer money. Synthetic temporary-file tests exercise corrupt-file preservation, pre-replace interruption, post-replace uncertainty, parallel in-process appends, and operator unavailable behavior without running the monitor or payout workflow.
