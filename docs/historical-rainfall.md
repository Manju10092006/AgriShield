# Historical rainfall simulation

This is a historical demo, not live rainfall monitoring, a drought forecast, or an insurance decision. The bundled dataset records rainfall at state level. Its state labels are repeated in the legacy district field; that does not make the readings district-level.

For daily data, incomplete state-years are excluded, including years with missing or conflicting readings. The historical comparison uses ten complete, consecutive preceding calendar years, not the current year's rainfall. Historical drought frequency only includes earlier years that could themselves be evaluated. When no prior evaluated year exists, the frequency defaults to zero for scoring; it does not establish that no drought previously occurred. A zero or unavailable baseline is not evaluated. The risk score is normalized across the evaluated historical sample, not calibrated as a probability.

Local payout records are simulation outputs only. They do not transfer funds and must not be used to make financial decisions.
