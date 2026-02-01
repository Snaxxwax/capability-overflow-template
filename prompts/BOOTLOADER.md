I am providing you with the full architectural specification for "Capability Overflow" by reading the file located at prompts/DOCS.xml.

Your Instructions:
- Ingest these 10 files as your absolute source of truth.
- Do not deviate from the 00_SYSTEM_INSTRUCTIONS.md.
- Create the project structure exactly as defined.
- Begin by generating the schema.sql for PostgreSQL and the types.ts based on 04_MANIFEST_SCHEMA.json and 02_ARCHITECTURE.md.

Stop Conditions:
- If any specification is ambiguous or conflicting: STOP.
- Output (1) the ambiguity, (2) the minimal doc patch required, and (3) the patch text. Do not invent behavior.

Constraint:
- Do not write any implementation code until you have confirmed you understand the Gauntlet protocol defined in file 05.

Read and ingest: prompts/DOCS.xml
